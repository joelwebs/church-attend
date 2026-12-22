
import { useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  LockKeyhole,
  User,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import "../styles/auth.css";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  const { login, isLoading } = useAuth();
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");

    try {
      await login({ username: username.trim(), password });
      navigate("/dashboard", { replace: true });
    } catch (err: unknown) {
      const apiError = err as {
        response?: {
          data?: {
            detail?: string;
          };
        };
      };

      setError(
        apiError.response?.data?.detail ||
          "Unable to sign in. Please check your connection and try again."
      );
    }
  };

  return (
    <main className="login-page">
      <motion.section
        className="login-card"
        initial={
          shouldReduceMotion
            ? false
            : { opacity: 0, y: 25, scale: 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      >
        <div className="login-brand">
          <motion.div
            className="brand-logo-wrapper"
            initial={
              shouldReduceMotion
                ? false
                : { opacity: 0, scale: 0.65, rotate: -12 }
            }
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{
              duration: 0.7,
              delay: 0.15,
              ease: "backOut",
            }}
          >
            <img
              src="/church-attend-icon.png"
              alt="ChurchAssist logo"
              className="brand-logo"
            />
          </motion.div>

          <motion.h1
            initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35, duration: 0.5 }}
          >
            ChurchAssist
          </motion.h1>

          <p>Empowering Churches. Simplifying Ministry.</p>
        </div>

        <div className="login-heading">
          <h2>Welcome back</h2>
          <p>Sign in to continue to your workspace.</p>
        </div>

        <form onSubmit={handleSubmit}>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}

          <label htmlFor="username">Username</label>

          <div className="login-input">
            <User size={19} />

            <input
              id="username"
              type="text"
              placeholder="Enter your username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <label htmlFor="password">Password</label>

          <div className="login-input">
            <LockKeyhole size={19} />

            <input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />

            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>

          <button
            className="login-button"
            type="submit"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <Loader2 size={18} className="loading-spinner" />
                Signing in...
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </form>

        <p className="login-footer">
          ChurchAssist © 2027
        </p>
      </motion.section>
    </main>
  );
}
