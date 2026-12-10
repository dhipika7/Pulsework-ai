import { Router } from "express";
import mongoose from "mongoose";

import Workspace from "../models/Workspace.js";
import WorkspaceUserMap from "../models/WorkspaceUserMap.js";
import User from "../models/User.js";
import Task from "../models/Task.js";

const router = Router();


// --------------------------------------------------
// GET ALL WORKSPACES FOR AUTHENTICATED USER
// --------------------------------------------------

router.get("/", async (req, res) => {

    const userId = req.user.userId;

    try {

        const memberships = await WorkspaceUserMap.find({ userId }).lean();

        if (memberships.length === 0) {
            return res.json({ workspaces: [] });
        }

        const workspaceIds = memberships.map((m) => m.workspaceId);

        const roleByWorkspaceId = new Map(
            memberships.map((m) => [String(m.workspaceId), m.role])
        );

        const [workspaceDocs, memberCounts, taskCounts] = await Promise.all([

            Workspace.find({ _id: { $in: workspaceIds } })
                .sort({ createdAt: -1 })
                .lean(),

            WorkspaceUserMap.aggregate([
                {
                    $match: {
                        workspaceId: { $in: workspaceIds }
                    }
                },
                {
                    $group: {
                        _id: "$workspaceId",
                        count: { $sum: 1 }
                    }
                }
            ]),

            Task.aggregate([
                {
                    $match: {
                        visibility: "collaborate",
                        workspaceId: { $in: workspaceIds }
                    }
                },
                {
                    $group: {
                        _id: "$workspaceId",
                        count: { $sum: 1 }
                    }
                }
            ])

        ]);

        const memberCountMap = new Map(
            memberCounts.map((item) => [String(item._id), item.count])
        );

        const taskCountMap = new Map(
            taskCounts.map((item) => [String(item._id), item.count])
        );

        const workspaces = workspaceDocs.map((ws) => {

            const idStr = String(ws._id);

            return {
                _id: ws._id,
                id: ws._id,
                name: ws.name,
                role: roleByWorkspaceId.get(idStr),
                memberCount: memberCountMap.get(idStr) ?? 0,
                taskCount: taskCountMap.get(idStr) ?? 0,
                createdBy: ws.createdBy,
                createdAt: ws.createdAt
            };

        });

        return res.json({ workspaces });

    } catch (err) {

        console.error("Fetch workspaces error:", err);

        return res.status(500).json({
            message: "Failed to fetch workspaces"
        });

    }

});


// --------------------------------------------------
// GET WORKSPACE MEMBERS
// ONLY WORKSPACE MEMBERS CAN VIEW MEMBERS
// --------------------------------------------------

router.get("/:workspaceId/members", async (req, res) => {

    const { workspaceId } = req.params;
    const userId = req.user.userId;

    try {

        if (!mongoose.isValidObjectId(workspaceId)) {

            return res.status(400).json({
                message: "Invalid workspace ID"
            });

        }

        const workspace = await Workspace.findById(workspaceId).lean();

        if (!workspace) {

            return res.status(404).json({
                message: "Workspace not found"
            });

        }

        const requesterMembership = await WorkspaceUserMap.findOne({
            userId,
            workspaceId
        }).lean();

        if (!requesterMembership) {

            return res.status(403).json({
                message: "You are not a member of this workspace"
            });

        }

        const memberMappings = await WorkspaceUserMap.find({ workspaceId })
            .populate("userId", "name email")
            .lean();

        const members = memberMappings.map((mapping) => {

            const user =
                mapping.userId && typeof mapping.userId === "object"
                    ? mapping.userId
                    : null;

            return {
                userId: user?._id ?? mapping.userId,
                name: user?.name || "",
                email: user?.email || "",
                role: mapping.role,
                workspaceId: mapping.workspaceId
            };

        });

        return res.json({
            workspaceId,
            currentUserRole: requesterMembership.role,
            members
        });

    } catch (err) {

        console.error("Fetch workspace members error:", err);

        return res.status(500).json({
            message: "Failed to fetch workspace members"
        });

    }

});


// --------------------------------------------------
// CREATE WORKSPACE
// CREATOR AUTOMATICALLY BECOMES ADMIN
// --------------------------------------------------

router.post("/", async (req, res) => {

    const { name } = req.body || {};
    const userId = req.user.userId;

    if (!name || typeof name !== "string" || !name.trim()) {

        return res.status(400).json({
            message: "Workspace name is required"
        });

    }

    let createdWorkspace;

    try {

        createdWorkspace = await Workspace.create({
            name: name.trim(),
            createdBy: userId
        });

        try {

            await WorkspaceUserMap.create({
                userId,
                workspaceId: createdWorkspace._id,
                role: "admin"
            });

        } catch (mappingError) {

            await Workspace.findByIdAndDelete(createdWorkspace._id);

            throw mappingError;

        }

        return res.status(201).json({
            message: "Workspace created successfully",
            workspace: createdWorkspace
        });

    } catch (err) {

        console.error("Workspace creation error:", err);

        return res.status(500).json({
            message: "Failed to create workspace"
        });

    }

});


// --------------------------------------------------
// ADD MEMBER TO WORKSPACE
// ONLY ADMIN CAN ADD MEMBERS
// --------------------------------------------------

router.post("/:workspaceId", async (req, res) => {

    const { workspaceId } = req.params;
    const { email } = req.body || {};

    const adminId = req.user.userId;

    try {

        // STEP 1: VALIDATE WORKSPACE ID

        if (!mongoose.isValidObjectId(workspaceId)) {

            return res.status(400).json({
                message: "Invalid workspace ID"
            });

        }


        // STEP 2: VALIDATE EMAIL

        if (!email || typeof email !== "string" || !email.trim()) {

            return res.status(400).json({
                message: "Email is required"
            });

        }

        const normalizedEmail = email.trim().toLowerCase();


        // STEP 3: VERIFY WORKSPACE EXISTS

        const workspace = await Workspace.findById(workspaceId);

        if (!workspace) {

            return res.status(404).json({
                message: "Workspace not found"
            });

        }


        // STEP 4: VERIFY REQUESTER IS ADMIN

        const adminMembership = await WorkspaceUserMap.findOne({
            userId: adminId,
            workspaceId,
            role: "admin"
        });

        if (!adminMembership) {

            return res.status(403).json({
                message: "Only workspace admins can add members"
            });

        }


        // STEP 5: FIND USER USING EMAIL

        const newUser = await User.findOne({
            email: normalizedEmail
        }).select("_id email");

        if (!newUser) {

            return res.status(404).json({
                message: "No registered user found with this email"
            });

        }


        // STEP 6: CHECK EXISTING MEMBERSHIP

        const existingMembership = await WorkspaceUserMap.findOne({
            userId: newUser._id,
            workspaceId
        });

        if (existingMembership) {

            return res.status(409).json({
                message: "User is already a member of this workspace"
            });

        }


        // STEP 7: ADD USER AS MEMBER

        const newMembership = await WorkspaceUserMap.create({
            userId: newUser._id,
            workspaceId,
            role: "member"
        });


        // STEP 8: ADD USER'S CONNECTED SOCKETS TO WORKSPACE ROOM

        try {

            await req.workspaceSockets.addUserToRoom(
                newUser._id,
                workspaceId
            );

            console.log(
                `${newUser._id} joined workspace:${workspaceId}`
            );

        } catch (socketError) {

            // Membership is already saved in MongoDB.
            // Socket synchronization failure should not undo membership.

            console.error(
                "Workspace room synchronization error:",
                socketError.message
            );

        }


        // STEP 9: SEND RESPONSE

        return res.status(201).json({

            message: "Member added successfully",

            member: {
                userId: newUser._id,
                email: newUser.email,
                role: newMembership.role,
                workspaceId: newMembership.workspaceId
            }

        });

    } catch (err) {

        // HANDLE DUPLICATE MEMBERSHIP

        if (err.code === 11000) {

            return res.status(409).json({
                message: "User is already a member of this workspace"
            });

        }

        console.error("Add workspace member error:", err);

        return res.status(500).json({
            message: "Failed to add workspace member"
        });

    }

});


export default router;