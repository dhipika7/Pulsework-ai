
import { describe, test, expect, jest, beforeEach } from "@jest/globals";

import workspaceRouter from "../routes/workspace.js";
import Workspace from "../models/Workspace.js";
import WorkspaceUserMap from "../models/WorkspaceUserMap.js";

jest.mock("../models/Workspace.js", () => ({
    default: {
        find: jest.fn(),
        create: jest.fn(),
        findById: jest.fn(),
        findByIdAndDelete: jest.fn()
    }
}));

jest.mock("../models/WorkspaceUserMap.js", () => ({
    default: {
        find: jest.fn(),
        create: jest.fn(),
        findOne: jest.fn(),
        aggregate: jest.fn()
    }
}));

describe("Workspace API Testing", () => {

    let req;
    let res;

    beforeEach(() => {
        jest.clearAllMocks();

        req = {
            user: { userId: "12345" },
            params: {},
            body: {}
        };

        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };
    });

    // Get route handler
    const getHandler = (path, method) => {
        const route = workspaceRouter.stack.find(
            layer => layer.route?.path === path &&
                     layer.route?.methods[method]
        );

        return route.route.stack[0].handle;
    };

    // 1. Get workspaces when user has no memberships
    test("Get workspaces when no memberships exist", async () => {

        WorkspaceUserMap.find.mockReturnValue({
            lean: jest.fn().mockResolvedValue([])
        });

        const handler = getHandler("/", "get");

        await handler(req, res);

        expect(res.json).toHaveBeenCalledWith({
            workspaces: []
        });
    });

    // 2. Invalid workspace ID
    test("Get members with invalid workspace ID", async () => {

        req.params.workspaceId = "invalid";

        const handler = getHandler("/:workspaceId/members", "get");

        await handler(req, res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            message: "Invalid workspace ID"
        });
    });

    // 3. Workspace name missing
    test("Create workspace without name", async () => {

        req.body = {};

        const handler = getHandler("/", "post");

        await handler(req, res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            message: "Workspace name is required"
        });
    });

    // 4. Successfully create workspace
    test("Create workspace successfully", async () => {

        Workspace.create.mockResolvedValue({
            _id: "507f1f77bcf86cd799439011",
            name: "My Workspace",
            createdBy: "12345"
        });

        WorkspaceUserMap.create.mockResolvedValue({
            role: "admin"
        });

        req.body = {
            name: "My Workspace"
        };

        const handler = getHandler("/", "post");

        await handler(req, res);

        expect(Workspace.create).toHaveBeenCalled();

        expect(WorkspaceUserMap.create).toHaveBeenCalledWith({
            userId: "12345",
            workspaceId: "507f1f77bcf86cd799439011",
            role: "admin"
        });

        expect(res.status).toHaveBeenCalledWith(201);
    });

    // 5. Add member with invalid workspace ID
    test("Add member with invalid workspace ID", async () => {

        req.params.workspaceId = "invalid";
        req.body = {
            email: "test@gmail.com"
        };

        const handler = getHandler("/:workspaceId", "post");

        await handler(req, res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            message: "Invalid workspace ID"
        });
    });

});
