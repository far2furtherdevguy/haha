// copy three.js into www so the app works offline
import { cpSync, mkdirSync, readdirSync } from "node:fs";
mkdirSync("www/vendor", { recursive: true });
for (const f of readdirSync("node_modules/three/build"))
  if (f === "three.module.js" || f === "three.core.js") cpSync("node_modules/three/build/" + f, "www/vendor/" + f);
console.log("vendored three.js", readdirSync("www/vendor").join(", "));
