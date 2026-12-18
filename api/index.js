import { startServer } from "../server.js";

let appPromise;

export default async function handler(req, res) {
  appPromise ??= startServer();
  const app = await appPromise;
  return app(req, res);
}