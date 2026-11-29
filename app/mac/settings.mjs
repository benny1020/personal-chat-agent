// Share the same private configuration between interactive setup and launchd.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { dataDirectory } from "./pairing.mjs";
const file = join(dataDirectory(), "host.env");
if (existsSync(file)) process.loadEnvFile(file);
