import express from "express";
import mongoose from "mongoose";
import taskrouter from "./routes/tasks.js";
import requireAuth from "./middlewares/auth.js";

import { describe, expect, test } from "@jest/globals";
import request from "supertest";
import jwt from "jsonwebtoken";

const app = express();

app.use(express.json());
app.use("/api/task", requireAuth, taskrouter);

const token = jwt.sign(
    { userId: "12345" },
    process.env.JWT_SECRET
);

describe("Test task based API calls/paths", () => {

    test("Create a task without title", async () => {

        const response = await request(app)
            .post("/api/task/")
            .set("Authorization", `Bearer ${token}`)
            .send({
                owner: "Dhipika",
                description: "Complete project"
            });

        expect(response.status).toBe(400);

        expect(response.body.message).toBe("Task title is required");

    });

});