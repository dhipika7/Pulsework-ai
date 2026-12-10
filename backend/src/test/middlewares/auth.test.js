
import requireAuth from "../../middlewares/auth";
import {
    expect,
    test,
    describe,
    beforeEach
} from "@jest/globals";

describe("Testing Authentication requirement middleware", () => {
    let req;
    let res;
    let next;

    beforeEach(() => {
        req = {
            headers: {}
        };

        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };

        next = jest.fn();
    });

    test("Auth header is missing", () => {
        requireAuth(req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);

        expect(res.json).toHaveBeenCalledWith({
            message: "Login required"
        });

        expect(next).not.toHaveBeenCalled();
    });

    test("Auth token is not in the expected format", () => {
        req.headers.authorization = "Basic abc123";

        requireAuth(req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);

        expect(res.json).toHaveBeenCalledWith({
            message: "Login required"
        });

        expect(next).not.toHaveBeenCalled();
    });

    test("Auth token is invalid", () => {
    req.headers.authorization = "Bearer invalid_token_123";

    requireAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);

    expect(res.json).toHaveBeenCalledWith({
        message: "Invalid or expired token"
    });

    expect(next).not.toHaveBeenCalled();
});
    test("Auth token is valid", () => {
    const token = jwt.sign(
        { userId: "12345" },
        process.env.JWT_SECRET
    );

    req.headers.authorization = `Bearer ${token}`;

    requireAuth(req, res, next);

    expect(next).toHaveBeenCalled();

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
});

});
