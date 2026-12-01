import express from "express";
import { register, login, googleLogin, getSession, completeProfile } from "../controllers/authController.js";
import { authRequired } from "../middleware/authMiddleware.js";
import { requestPasswordReset, resetPassword, verifyResetCode } from "../controllers/passwordResetController.js";
import { startSignup, checkSignupCode } from "../controllers/signupVerificationController.js";
import {
  loginLimiter,
  loginIpLimiter,
  registerLimiter,
  passwordResetLimiter,
  signupCodeLimiter,
  signupVerifyLimiter,
  accountDeleteLimiter,
  resetVerifyLimiter,
} from "../middleware/rateLimits.js";
import { getDeletionStatus, deleteMyAccount } from "../controllers/accountController.js";

import { LIMITS, limitText } from "../utils/inputLimits.js";

const router = express.Router();

const EMAIL = { email: ["Email", LIMITS.email] };
const PASSWORD = { password: ["Password", LIMITS.password] };

router.post("/signup/start", signupCodeLimiter, limitText({ ...EMAIL, phone: ["Mobile number", LIMITS.phone] }), startSignup);
// Checks the emailed code on its own sign-up screen (doesn't use it up).
router.post(
  "/signup/verify",
  signupVerifyLimiter,
  limitText({ ...EMAIL, phone: ["Mobile number", LIMITS.phone], email_code: ["Code", 10], phone_code: ["Code", 10] }),
  checkSignupCode
);
router.post(
  "/register",
  registerLimiter,
  limitText({
    first_name: ["First name", LIMITS.personName],
    middle_name: ["Middle name", LIMITS.personName],
    last_name: ["Last name", LIMITS.personName],
    ...EMAIL,
    phone: ["Mobile number", LIMITS.phone],
    ...PASSWORD,
    street: ["Street", LIMITS.addressLine],
    barangay: ["Barangay", LIMITS.addressLine],
  }),
  register
);
router.post("/login", loginIpLimiter, loginLimiter, limitText({ ...EMAIL, ...PASSWORD }), login);
router.post("/google-login", loginIpLimiter, googleLogin);
router.get("/session", authRequired, getSession);
// Deleting your own account (utils/accountDeletion.js). Only the owner, after
// confirming with their password or Google.
router.get("/account/deletion", authRequired, getDeletionStatus);
router.post("/account/delete", authRequired, accountDeleteLimiter, limitText(PASSWORD), deleteMyAccount);
// "Finish setting up": birthday, phone and address a Google account still needs.
router.post(
  "/complete-profile",
  authRequired,
  limitText({ phone: ["Mobile number", LIMITS.phone], street: ["Street", LIMITS.addressLine], barangay: ["Barangay", LIMITS.addressLine] }),
  completeProfile
);
router.post("/forgot-password", passwordResetLimiter, limitText(EMAIL), requestPasswordReset);
// Checks the reset code on its own screen and returns a one-time reset token.
router.post("/forgot-password/verify", resetVerifyLimiter, limitText({ ...EMAIL, code: ["Code", 10] }), verifyResetCode);
router.post("/reset-password", passwordResetLimiter, limitText({ ...EMAIL, ...PASSWORD, code: ["Code", 10], reset_token: ["Reset token", 100] }), resetPassword);

export default router;
