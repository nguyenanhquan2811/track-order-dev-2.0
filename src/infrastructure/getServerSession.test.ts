import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";

const requireFromHere = createRequire(import.meta.url);
const reactRoot = dirname(requireFromHere.resolve("next/dist/compiled/react/package.json"));
const serverReact = requireFromHere(resolve(reactRoot, "react.react-server.js")) as typeof import("react");
const reactDomRoot = dirname(requireFromHere.resolve("next/dist/compiled/react-dom/package.json"));

// Use Next's actual matching React/RSC renderer pair. An isolated CommonJS
// loader supplies those real modules without changing process-wide require state.
function loadModule<T>(filename: string, overrides: Record<string, unknown>): T {
  const source = readFileSync(filename, "utf8");
  const code = filename.endsWith(".ts")
    ? ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    : source;
  const loaded = { exports: {} };
  const localRequire = createRequire(filename);
  compileFunction(code, ["exports", "require", "module", "__filename", "__dirname"], { filename })(
    loaded.exports,
    (name: string) => Object.hasOwn(overrides, name) ? overrides[name] : localRequire(name),
    loaded,
    filename,
    dirname(filename),
  );
  return loaded.exports as T;
}

const rendererRoot = dirname(requireFromHere.resolve("next/dist/compiled/react-server-dom-webpack/package.json"));
const renderer = loadModule<{
  renderToReadableStream: (model: unknown, modules: object) => Promise<ReadableStream<Uint8Array>>;
}>(resolve(rendererRoot, "cjs/react-server-dom-webpack-server.node.development.js"), {
  react: serverReact,
  "react-dom": loadModule(resolve(reactDomRoot, "cjs/react-dom.react-server.development.js"), { "next/dist/compiled/react": serverReact }),
});

function session(id: number): Session {
  return { expires: "2099-01-01T00:00:00Z", user: { id } } as Session;
}

function setup() {
  const auth = vi.fn<() => Promise<Session | null>>();
  const { getServerSession } = loadModule<{ getServerSession: () => Promise<Session | null> }>(
    resolve(dirname(fileURLToPath(import.meta.url)), "getServerSession.ts"),
    { react: serverReact, "server-only": {}, "./auth": { auth } },
  );
  return { auth, getServerSession };
}

async function render(component: () => Promise<string>) {
  const stream = await renderer.renderToReadableStream(serverReact.createElement(component), {});
  return new Response(stream).text();
}

describe("getServerSession RSC request scope", () => {
  it("shares in-flight auth work within one render and rechecks a later request", async () => {
    const { auth, getServerSession } = setup();
    auth.mockResolvedValueOnce(session(7)).mockResolvedValueOnce(null);

    async function Page() {
      const [layoutSession, actorSession] = await Promise.all([getServerSession(), getServerSession()]);
      expect(actorSession).toBe(layoutSession);
      return layoutSession ? `user-${layoutSession.user.id}` : "revoked-session";
    }

    expect(await render(Page)).toContain("user-7");
    expect(auth).toHaveBeenCalledTimes(1);
    expect(await render(Page)).toContain("revoked-session");
    expect(auth).toHaveBeenCalledTimes(2);
  });

  it("isolates concurrent renders for different users", async () => {
    const { auth, getServerSession } = setup();
    const pending: Array<(value: Session) => void> = [];
    auth.mockImplementation(() => new Promise((resolveSession) => { pending.push(resolveSession); }));
    async function Page() {
      const [first, second] = await Promise.all([getServerSession(), getServerSession()]);
      expect(second).toBe(first);
      return `user-${first?.user.id}`;
    }
    const firstRender = render(Page);
    const secondRender = render(Page);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[0](session(7));
    pending[1](session(8));
    const outputs = await Promise.all([firstRender, secondRender]);
    expect(outputs.filter((output) => output.includes("user-7"))).toHaveLength(1);
    expect(outputs.filter((output) => output.includes("user-8"))).toHaveLength(1);
    expect(auth).toHaveBeenCalledTimes(2);
  });

  it("does not cache calls outside an RSC render", async () => {
    const { auth, getServerSession } = setup();
    auth.mockResolvedValueOnce(session(7)).mockResolvedValueOnce(null);
    expect((await getServerSession())?.user.id).toBe(7);
    expect(await getServerSession()).toBeNull();
    expect(auth).toHaveBeenCalledTimes(2);
  });
});
