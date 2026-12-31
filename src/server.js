BigInt.prototype.toJSON = function () {
  return this.toString();
};

require("dotenv").config();
const http=require("http");
const app=require("./app");
const {connectDB, disconnectDB}= require("./config/database")
const { pingRedis } = require("./config/redis");
const { initSocket } = require("./socket/io");
const { startStatusCleanup } = require("./modules/status/status.cleanup");
const { closeOrphanedCalls } = require("./modules/calls/calls.service");

const port=process.env.PORT || 5000;
const server=http.createServer(app);

// Attaches Socket.IO to the SAME http.Server Express is already using —
// does not open a second port. Safe to do before server.listen() below;
// Socket.IO just registers itself as an "upgrade" handler on the server.
initSocket(server);

async function startServer() {
  await connectDB(); // fails fast if the DB is unreachable, before accepting requests
 await pingRedis(); // best-effort — doesn't block startup if Redis is down
  try {
    const closed = await closeOrphanedCalls();
    if (closed) console.log(`Closed ${closed} call(s) left open by the last shutdown`);
  } catch (err) {
    console.error("Could not close orphaned calls:", err.message);
  }
 
  server.listen(port, () => {
    console.log(`Server is running on port ${port}`);
    startStatusCleanup(); // purge expired 24h statuses
  });
}

startServer();


// Graceful shutdown — close DB connections cleanly on Ctrl+C / process kill
process.on("SIGINT", async () => {
  await disconnectDB();
  server.close(() => process.exit(0));
});
 
process.on("SIGTERM", async () => {
  await disconnectDB();
  server.close(() => process.exit(0));
});