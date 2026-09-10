// Usage: VERCEL_TOKEN=... node import-env.js <env-file> <production|preview|development>
// Run `vercel link` first and verify the linked customer project.
async function main() {
    const [{ readFileSync }, { execFileSync }, { parseEnv }] = await Promise.all([
        import("node:fs"),
        import("node:child_process"),
        import("node:util"),
    ]);
    const [envFile, environment] = process.argv.slice(2);
    const token = process.env.VERCEL_TOKEN;
    if (!envFile || !["production", "preview", "development"].includes(environment) || !token) {
        console.error("Cần VERCEL_TOKEN và hai tham số: <env-file> <production|preview|development>.");
        process.exitCode = 1;
        return;
    }

    const variables = parseEnv(readFileSync(envFile, "utf8"));
    let failed = 0;
    for (const [name, value] of Object.entries(variables)) {
        if (name === "VERCEL_TOKEN") continue;
        try {
            execFileSync("vercel", ["env", "add", name, environment, "--token", token, "--yes"], {
                input: value,
                stdio: ["pipe", "pipe", "pipe"],
            });
            console.log(`Đã import biến: ${name}`);
        } catch {
            failed += 1;
            // Do not print CLI arguments or output: they may contain credentials.
            console.error(`Không thể import biến: ${name}. Kiểm tra project, quyền truy cập và biến đã tồn tại.`);
        }
    }
    if (failed) {
        console.error(`Import chưa hoàn tất: ${failed} biến thất bại.`);
        process.exitCode = 1;
    } else {
        console.log("Đã import hoàn tất.");
    }
}

main().catch(() => {
    console.error("Không thể đọc file môi trường. Kiểm tra đường dẫn và quyền đọc.");
    process.exitCode = 1;
});
