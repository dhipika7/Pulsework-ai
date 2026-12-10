import { Router } from "express";
import mongoose from "mongoose";

import Task from "../models/Task.js";
import WorkspaceUserMap from "../models/WorkspaceUserMap.js";

import {
    deleteCloudinaryAttachments,
    isCloudinaryConfigured,
    uploadAttachmentBuffer,
} from "../config/cloudinary.js";

import {
    getMaxAttachmentsPerTask,
    parseTaskAttachments,
} from "../middlewares/upload.js";

const router = Router();


// --------------------------------------------------
// HELPER: Parse attachment IDs
// --------------------------------------------------

const parseIdList = (rawValue) => {
    if (!rawValue) return [];

    if (Array.isArray(rawValue)) {
        return rawValue
            .map((id) => String(id).trim())
            .filter(Boolean);
    }

    if (typeof rawValue === "string") {
        const trimmed = rawValue.trim();

        if (!trimmed) return [];

        try {
            const parsed = JSON.parse(trimmed);

            if (Array.isArray(parsed)) {
                return parsed
                    .map((id) => String(id).trim())
                    .filter(Boolean);
            }
        } catch {
            return trimmed
                .split(",")
                .map((id) => id.trim())
                .filter(Boolean);
        }

        return [trimmed];
    }

    return [];
};


// --------------------------------------------------
// HELPER: Upload attachments to Cloudinary
// --------------------------------------------------

const uploadFilesToCloudinary = async (files, userId) => {

    if (!files || files.length === 0) {
        return [];
    }

    console.log("[CLOUDINARY] configuration check", {
        CLOUD_NAME: Boolean(process.env.CLOUDINARY_CLOUD_NAME?.trim()),
        API_KEY: Boolean(process.env.CLOUDINARY_API_KEY?.trim()),
        API_SECRET: Boolean(process.env.CLOUDINARY_API_SECRET?.trim()),
        configured: isCloudinaryConfigured(),
        fileCount: files.length,
    });

    if (!isCloudinaryConfigured()) {
        const err = new Error(
            "Cloudinary is not configured. Please set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
        );

        err.statusCode = 503;
        throw err;
    }

    const settled = await Promise.allSettled(
        files.map((file) =>
            uploadAttachmentBuffer({
                buffer: file.buffer,
                originalName: file.originalname,
                mimeType: file.normalizedMimeType || file.mimetype,
                size: file.size,
                extension: file.detectedExtension,
                resourceType: file.cloudinaryResourceType,
                userId,
            })
        )
    );

    const uploaded = [];
    const errors = [];

    settled.forEach((outcome) => {
        if (outcome.status === "fulfilled") {
            uploaded.push(outcome.value);
        } else {
            errors.push(outcome.reason);
        }
    });

    if (errors.length > 0) {

        if (uploaded.length > 0) {
            const rollback = await deleteCloudinaryAttachments(uploaded);

            if (rollback.failures.length > 0) {
                console.error(
                    "Failed to roll back partial Cloudinary uploads:",
                    rollback.failures
                );
            }
        }

        const firstError = errors[0];

        const err = new Error(
            firstError?.message ||
            "Failed to upload attachment(s) to Cloudinary."
        );

        err.statusCode =
            firstError?.statusCode ||
            (firstError?.http_code === 499 ? 504 : 502);

        throw err;
    }

    return uploaded;
};


// --------------------------------------------------
// HELPER: Get user's workspace IDs
// --------------------------------------------------

const getUserWorkspaceIds = async (userId) => {

    const memberships = await WorkspaceUserMap.find({
        userId,
    }).select("workspaceId");

    return memberships.map((membership) =>
        membership.workspaceId
    );
};


// --------------------------------------------------
// HELPER: Check whether user can modify/delete a task
// Personal: owner only
// Collaborative: workspace ADMIN only
// --------------------------------------------------

const canModifyTask = async (task, userId) => {

    if (task.visibility === "personal") {
        if (String(task.userId) === String(userId)) {
            return { allowed: true };
        }
        return {
            allowed: false,
            message: "You do not have permission to modify this task",
        };
    }

    if (task.visibility === "collaborate" && task.workspaceId) {

        const membership = await WorkspaceUserMap.findOne({
            userId,
            workspaceId: task.workspaceId,
        }).lean();

        if (!membership) {
            return {
                allowed: false,
                message: "You are not a member of this workspace",
            };
        }

        if (membership.role !== "admin") {
            return {
                allowed: false,
                message: "Only workspace admins can modify collaborative tasks",
            };
        }

        return { allowed: true };
    }

    return {
        allowed: false,
        message: "You do not have permission to modify this task",
    };
};


// --------------------------------------------------
// GET ALL TASKS
// Personal tasks + Collaborative workspace tasks
// --------------------------------------------------

router.get("/", async (req, res) => {

    try {

        const userId = req.user.userId;

        const workspaceIds = await getUserWorkspaceIds(userId);

        const tasks = await Task.find({
            $or: [
                {
                    userId,
                    visibility: "personal",
                },
                {
                    visibility: "collaborate",
                    workspaceId: {
                        $in: workspaceIds,
                    },
                },
            ],
        });

        return res.json(tasks);

    } catch (err) {

        console.error("Failed to fetch tasks:", err);

        return res.status(500).json({
            message: "Failed to fetch tasks",
        });
    }
});


// --------------------------------------------------
// GET SINGLE TASK
// --------------------------------------------------

router.get("/:id", async (req, res) => {

    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    try {

        const userId = req.user.userId;

        const workspaceIds = await getUserWorkspaceIds(userId);

        const task = await Task.findOne({
            _id: req.params.id,

            $or: [
                {
                    userId,
                    visibility: "personal",
                },
                {
                    visibility: "collaborate",
                    workspaceId: {
                        $in: workspaceIds,
                    },
                },
            ],
        });

        if (!task) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        return res.json(task);

    } catch (err) {

        console.error("Failed to fetch task:", err);

        return res.status(500).json({
            message: "Failed to fetch task",
        });
    }
});


// --------------------------------------------------
// CREATE TASK
// --------------------------------------------------

router.post("/", parseTaskAttachments, async (req, res) => {

    const {
        title,
        description = "",
        status = "To do",
        owner,
        visibility = "personal",
        workspaceId,
    } = req.body || {};

    const userId = req.user.userId;

    try {

        // Validate visibility.
        if (!["personal", "collaborate"].includes(visibility)) {
            return res.status(400).json({
                message: "Invalid visibility value",
            });
        }

        let selectedWorkspaceId = null;

        // PERSONAL TASK
        if (visibility === "personal") {

            if (workspaceId) {
                return res.status(400).json({
                    message: "Personal tasks cannot belong to a workspace",
                });
            }

        }

        // COLLABORATIVE TASK
        if (visibility === "collaborate") {

            if (!workspaceId) {
                return res.status(400).json({
                    message: "Workspace is required for collaborative tasks",
                });
            }

            if (!mongoose.isValidObjectId(workspaceId)) {
                return res.status(400).json({
                    message: "Invalid workspace ID",
                });
            }

            // Check workspace membership and admin role.
            const membership = await WorkspaceUserMap.findOne({
                userId,
                workspaceId,
            }).lean();

            if (!membership) {
                return res.status(403).json({
                    message: "You are not a member of this workspace",
                });
            }

            if (membership.role !== "admin") {
                return res.status(403).json({
                    message: "Only workspace admins can create collaborative tasks",
                });
            }

            selectedWorkspaceId = workspaceId;
        }

        // Create task document.
        const taskDoc = new Task({
            title,
            description,
            status,
            owner,

            userId,

            visibility,
            workspaceId: selectedWorkspaceId,

            attachments: [],
        });

        // Validate before uploading attachments.
        await taskDoc.validate();

        let uploadedAttachments = [];

        try {

            uploadedAttachments = await uploadFilesToCloudinary(
                req.uploadedFiles,
                userId
            );

            taskDoc.attachments = uploadedAttachments;

            console.log("[DB] saving task", {
                attachmentCount: uploadedAttachments.length,
            });

            const createdTask = await taskDoc.save();

            console.log("[DB] task saved", {
                taskId: String(createdTask._id),
                visibility: createdTask.visibility,
                workspaceId: createdTask.workspaceId,
                attachmentCount: createdTask.attachments?.length ?? 0,
            });

            return res.status(201).json({
                message: "Task created successfully",
                task: createdTask,
            });

        } catch (err) {

            // Roll back uploaded attachments if task creation fails.
            if (uploadedAttachments.length > 0) {

                const rollback =
                    await deleteCloudinaryAttachments(uploadedAttachments);

                if (rollback.failures.length > 0) {
                    console.error(
                        "Failed to roll back Cloudinary uploads:",
                        rollback.failures
                    );
                }
            }

            throw err;
        }

    } catch (err) {

        console.error("Failed to create task:", err);

        const statusCode =
            err.statusCode ||
            (err.name === "ValidationError" ? 400 : 500);

        return res.status(statusCode).json({
            message: err.message || "Failed to create task",
        });
    }
});


// --------------------------------------------------
// UPDATE TASK
// --------------------------------------------------

router.put("/:id", parseTaskAttachments, async (req, res) => {

    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    try {

        const userId = req.user.userId;

        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        // Check whether the user can update this task.
        const permission = await canModifyTask(task, userId);

        if (!permission.allowed) {
            return res.status(403).json({
                message: permission.message,
            });
        }

        const body = req.body || {};

        const allowedUpdateFields = [
            "title",
            "description",
            "status",
            "owner",
        ];

        allowedUpdateFields.forEach((field) => {

            if (
                Object.hasOwn(body, field) &&
                body[field] !== undefined
            ) {
                task[field] = body[field];
            }

        });

        // Update visibility if supplied.
        if (Object.hasOwn(body, "visibility")) {

            const newVisibility = body.visibility;

            if (!["personal", "collaborate"].includes(newVisibility)) {
                return res.status(400).json({
                    message: "Invalid visibility value",
                });
            }

            task.visibility = newVisibility;
        }

        // Handle workspace assignment.
        if (
            Object.hasOwn(body, "workspaceId") ||
            Object.hasOwn(body, "visibility")
        ) {

            if (task.visibility === "personal") {

                if (body.workspaceId) {
                    return res.status(400).json({
                        message: "Personal tasks cannot belong to a workspace",
                    });
                }

                task.workspaceId = null;

            } else {

                const newWorkspaceId = body.workspaceId || task.workspaceId;

                if (!newWorkspaceId) {
                    return res.status(400).json({
                        message: "Workspace is required for collaborative tasks",
                    });
                }

                if (!mongoose.isValidObjectId(newWorkspaceId)) {
                    return res.status(400).json({
                        message: "Invalid workspace ID",
                    });
                }

                const membership = await WorkspaceUserMap.findOne({
                    userId,
                    workspaceId: newWorkspaceId,
                }).lean();

                if (!membership) {
                    return res.status(403).json({
                        message: "You are not a member of this workspace",
                    });
                }

                if (membership.role !== "admin") {
                    return res.status(403).json({
                        message: "Only workspace admins can assign tasks to this workspace",
                    });
                }

                task.workspaceId = newWorkspaceId;
            }
        }

        // Handle attachment removal.
        const idsToRemove = new Set(
            parseIdList(
                body.removeAttachmentIds ??
                body.removedAttachmentIds
            )
        );

        const attachmentsToRemove = task.attachments.filter((att) =>
            idsToRemove.has(String(att._id))
        );

        const remainingAttachments = task.attachments.filter(
            (att) => !idsToRemove.has(String(att._id))
        );

        // Validate attachment count.
        const newFiles = req.uploadedFiles || [];

        const maxFiles = getMaxAttachmentsPerTask();

        if (remainingAttachments.length + newFiles.length > maxFiles) {
            return res.status(400).json({
                message: `You can attach at most ${maxFiles} files per task.`,
            });
        }

        await task.validate();

        // Upload new attachments.
        const newlyUploaded = await uploadFilesToCloudinary(
            newFiles,
            userId
        );

        task.attachments = [
            ...remainingAttachments,
            ...newlyUploaded,
        ];

        let savedTask;

        try {

            savedTask = await task.save();

        } catch (saveErr) {

            if (newlyUploaded.length > 0) {

                const rollback =
                    await deleteCloudinaryAttachments(newlyUploaded);

                if (rollback.failures.length > 0) {
                    console.error(
                        "Failed to roll back Cloudinary uploads:",
                        rollback.failures
                    );
                }
            }

            throw saveErr;
        }

        // Delete removed Cloudinary attachments after successful save.
        if (attachmentsToRemove.length > 0) {

            const cleanup =
                await deleteCloudinaryAttachments(attachmentsToRemove);

            if (cleanup.failures.length > 0) {
                console.error(
                    "Failed to delete removed Cloudinary attachments:",
                    cleanup.failures
                );
            }
        }

        return res.json({
            message: "Updated successfully",
            updatedtask: savedTask,
        });

    } catch (err) {

        console.error("Failed to update task:", err);

        const statusCode =
            err.statusCode ||
            (
                err.name === "ValidationError" ||
                    err.name === "CastError"
                    ? 400
                    : 500
            );

        return res.status(statusCode).json({
            message: err.message || "Failed to update task",
        });
    }
});


// --------------------------------------------------
// DELETE TASK
// Personal: owner only
// Collaborative: workspace ADMIN only
// --------------------------------------------------

router.delete("/:id", async (req, res) => {

    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    try {

        const userId = req.user.userId;

        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        const permission = await canModifyTask(task, userId);

        if (!permission.allowed) {
            return res.status(403).json({
                message: permission.message,
            });
        }

        const deletedTask = await Task.findByIdAndDelete(task._id);

        if (!deletedTask) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        // Clean up Cloudinary attachments.
        if (deletedTask.attachments?.length > 0) {

            const cleanup =
                await deleteCloudinaryAttachments(
                    deletedTask.attachments
                );

            if (cleanup.failures.length > 0) {
                console.error(
                    "Failed to delete Cloudinary attachments:",
                    cleanup.failures
                );
            }
        }

        return res.json({
            message: "Deleted successfully",
            DeletedTask: deletedTask,
        });

    } catch (err) {

        console.error("Failed to delete task:", err);

        return res.status(500).json({
            message: err.message || "Failed to delete task",
        });
    }
});


export default router;