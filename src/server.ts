import config from "@app/config/index.js";
import app from "./app.js";
import { createServer, type Server } from "http";
import colors from "colors";
import initiateSocketServer from './socket.app.js';

let server: Server;
const httpServer = createServer(app);
initiateSocketServer(httpServer);

async function main() {
  server = httpServer.listen(Number(config.port), config?.ip as string, () => {
    console.log(
      colors.italic.green.bold(
        `Server and Socket.io listening on http://${config?.ip}:${config.port}`,
      ),
    );
  });
}
main();
process.on("unhandledRejection", (err) => {
  console.log(`😈 unahandledRejection is detected , shutting down ...`, err);
  if (server) {
    server.close(() => {
      process.exit(1);
    });
  }
  process.exit(1);
});

process.on("uncaughtException", () => {
  console.log(`😈 uncaughtException is detected , shutting down ...`);
  process.exit(1);
});
