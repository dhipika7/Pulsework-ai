import { Router } from "express"
import bcrypt from "bcrypt"
import User from "../models/User.js"
import jwt from "jsonwebtoken"

const router = Router();

const publicUser = (user) => ({
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
});

router.post("/signup", async (req, res) => {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
        return res.status(400).json({
            message: "Name,email and passwords are required"
        })
    }
    if (password.length < 8) {
        return res.status(400).json({
            message: "Password must be atleast 8 charcater"
        })
    }
    try {
        const passwordHash = await bcrypt.hash(password, 10);
        const user = await User.create({
            name,
            email,
            passwordHash,
        });
        return res.status(201).json({
            message: "Account Created",
            user: publicUser(user),
        });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({
                message: "Email already exists",
            });
        }
        console.error(err);
        return res.status(500).json({
            message: "Failed to create account",
        });
    }
})

router.post("/login", async (req, res) => {

    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required" });
    }
    try {
        const user = await User.findOne({ email: email.trim().toLowerCase() })
            .select("+passwordHash");
        if (!user) {
            return res.status(401).json({ message: "Invalid email or password" });
        }
        const isMatch = await bcrypt.compare(password, user.passwordHash);
        if (!isMatch) {
            return res.status(401).json({ message: "Invalid email or password" });
        }
        const secret = process.env.JWT_SECRET;
        if (!secret) {
            return res.status(500).json({ message: "JWT secret is not configured" });
        }
        const token = jwt.sign(
            { userId: user.id, role: user.role },
            secret,
            { expiresIn: "2d" }
        );
        return res.json({ token, user: publicUser(user) });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Failed to sign in" });
    }

})

export default router
