const socketHandler = (io, workspaceSockets) => {

    const {
        joinRoom,
        leaveRoom,
        broadcastEvent
    } = workspaceSockets;


    io.on("connection", async (socket) => {

        console.log("User connected:", socket.id);

        const userId = socket.user.userId;

        // 1. CREATE PERSONAL USER ROOM
        const userRoom = `user:${userId}`;

        await socket.join(userRoom);

        console.log(`${userId} joined ${userRoom}`);


        // 2. JOIN WORKSPACE
        socket.on("join_workspace", async (workspaceId) => {

            try {

                await joinRoom(socket, workspaceId);

                socket.emit("workspace_joined", {
                    workspaceId,
                    message: "Successfully joined workspace"
                });

                console.log(
                    `${userId} joined workspace:${workspaceId}`
                );

            } catch (error) {

                socket.emit("workspace_error", {
                    message: error.message
                });

            }

        });


        // 3. LEAVE WORKSPACE
        socket.on("leave_workspace", async (workspaceId) => {

            try {

                await leaveRoom(socket, workspaceId);

                socket.emit("workspace_left", {
                    workspaceId,
                    message: "Successfully left workspace"
                });

            } catch (error) {

                socket.emit("workspace_error", {
                    message: error.message
                });

            }

        });


        // 4. BROADCAST WORKSPACE EVENT
        socket.on("workspace_broadcast", async (data) => {

            try {

                const { workspaceId, event, payload } = data || {};

                if (
                    typeof event !== "string" ||
                    !event.trim() ||
                    !payload ||
                    typeof payload !== "object" ||
                    Array.isArray(payload)
                ) {
                    throw new Error("Invalid broadcast data");
                }

                // Verify membership before broadcasting
                await joinRoom(socket, workspaceId);

                broadcastEvent(workspaceId, event, {
                    ...payload,
                    sender: userId
                });

            } catch (error) {

                socket.emit("workspace_error", {
                    message: error.message
                });

            }

        });


        // 5. DISCONNECT
        socket.on("disconnect", () => {

            console.log("Disconnected:", socket.id);

        });

    });

};

export default socketHandler;