export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" &&
      process.env.APP_RUNTIME_MODE === "production-aws" &&
      process.env.NEXT_PHASE !== "phase-production-build") {
    const { initializeOssBucketPolicy } = await import("./modules/documents/server");
    await initializeOssBucketPolicy();
  }
}
