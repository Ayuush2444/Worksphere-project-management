import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({
  appPath: "apps/web",
  buildOutputPath: "apps/web",
  packageJsonPath: "package.json",
});
