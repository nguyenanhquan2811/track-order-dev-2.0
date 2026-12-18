import "server-only";

import { cache } from "react";
import { auth } from "./auth";

/**
 * Share Auth.js work between the layout and actor lookup in one RSC render.
 * React owns this cache: separate renders never share a session. Outside an
 * RSC render (for example, an API handler), React calls auth() normally.
 * This does not replace the actor's independent current-permission DB lookup.
 */
export const getServerSession = cache(() => auth());
