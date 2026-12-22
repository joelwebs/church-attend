
import "../../styles/splash-screen.css";

export default function SplashScreen() {
  return (
    <div className="splash-screen">
      <div className="splash-reveal">
        <div className="splash-content">
          <h1 className="splash-title">
            ChurchAssist
          </h1>

          <p className="splash-subtitle">
            Empowering Churches. Simplifying Ministry.
          </p>
        </div>

        <p className="splash-copyright">
          © 2027 ChurchAssist. All rights reserved.
        </p>
      </div>
    </div>
  );
}
