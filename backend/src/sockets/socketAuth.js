
import jwt from "jsonwebtoken";

const socketAuth = (socket, next) => {
    try {
        const token = socket.handshake.auth?.token;

        if (!token) {
            return next(new Error("Not Authenticated"));
        }

        socket.user = jwt.verify(token, process.env.JWT_SECRET);

        next();

    } catch (error) {
        next(new Error("Invalid or expired token"));
    }
};

export default socketAuth;
