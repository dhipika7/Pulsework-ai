import "./config/env.js";

import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import http from "http";

import { Server } from "socket.io";

import taskrouter from "./routes/tasks.js";
import authRouter from "./routes/auth.js";
import workspaceRouter from "./routes/workspace.js";
import aiRouter from "./routes/ai.js";

import requireAuth from "./middlewares/auth.js";
import aiRateLimiter from "./middlewares/ratelimit.js";

import socketAuth from "./sockets/socketAuth.js";
import socketHandler from "./sockets/socketHandler.js";
import workspaceHandler from "./sockets/workspaceHandler.js";
import logger from "./config/logger.js";
import morgan from "morgan";


if (!process.env.JWT_SECRET) {

    logger.error("Missing required environment variable: JWT_SECRET");

    process.exit(1);

}


const app = express();

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "http://localhost:5173",
        methods: ["GET", "POST", "PUT", "DELETE"]
    }
});


const PORT = process.env.PORT || 3000;

const MONGO_URI =
    process.env.MONGO_URI ||
    "mongodb://127.0.0.1:27017/Pulse-Ai";


// --------------------------------------------------
// MIDDLEWARE
// --------------------------------------------------

app.use(express.json());

app.use(cors({
    origin: "http://localhost:5173"
}));


app.use((req, res, next) => {

    logger.info(req.method, req.path);

    next();

});

app.use(
    morgan("combined",{
        stream:{
            write:(message)=>{
                logger.http(message.trim());
            }
        }
    })
)


// --------------------------------------------------
// SOCKET.IO CONFIGURATION
// --------------------------------------------------

// 1. Authenticate Socket.IO connections
io.use(socketAuth);


// 2. Create shared workspace socket functions
const workspaceSockets = workspaceHandler(io);


// 3. Register Socket.IO event handlers
socketHandler(io, workspaceSockets);


// --------------------------------------------------
// EXPRESS ROUTES
// --------------------------------------------------

app.use("/api/task", requireAuth, taskrouter);

app.use("/api/auth", authRouter);

app.use("/api/ai", requireAuth, aiRateLimiter, aiRouter);


// Pass workspace socket functions to workspace routes
app.use(
    "/api/workspace",
    requireAuth,
    (req, res, next) => {

        req.workspaceSockets = workspaceSockets;

        next();

    },
    workspaceRouter
);


// --------------------------------------------------
// DATABASE CONNECTION AND SERVER START
// --------------------------------------------------

async function startServer() {
    try {
        await mongoose.connect(MONGO_URI);
        logger.info("Database Connected");

        await new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(PORT, () => {
                server.off("error", reject);
                resolve();
            });
        });

        logger.info(`API running at http://localhost:${PORT}`);
    } catch (error) {
        logger.error("Could not start the application", {
            error: error instanceof Error ? error.message : String(error)
        });

        try {
            await mongoose.disconnect();
        } catch (disconnectError) {
            logger.error("Could not close the database connection", {
                error: disconnectError instanceof Error
                    ? disconnectError.message
                    : String(disconnectError)
            });
        }

        process.exitCode = 1;
    }
}

startServer();