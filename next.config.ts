import type { NextConfig } from "next";

/** Set BASE_PATH to /thousand-bad-days when the page is served from that folder and not from the top of a site. */
const basePath = process.env.BASE_PATH ?? "";

export default { output: "export", basePath, env: { BASE_PATH: basePath } } satisfies NextConfig;
