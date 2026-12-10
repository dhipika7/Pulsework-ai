import http from "http";
import { Server } from "socket.io";

const server = http.createServer();

const io = new Server(server);

io.on("connection", (socket) => {

    console.log("A user connected:", socket.id);

    socket.on("send_message", (data) => {

        console.log("Message from:", socket.id);
        console.log("Received message:", data);

        io.emit("receive_message", {
            sender: socket.id,
            response: "Message received successfully",
            data
        });

    });

    socket.on("disconnect", () => {
        console.log("Disconnected:", socket.id);
    });

});

server.listen(3000, () => {
    console.log("Server running on port 3000");
});