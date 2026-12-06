import "../../styles/splash-screen.css";

export default function SplashScreen() {
  return (
    <div className="splash-screen">
      <div className="splash-content">
        <div className="splash-image-wrapper">
          <img
            src="/church.png"
            alt="Church"
            className="splash-image"
          />
        </div>

        <h1 className="splash-title">ChurchAttend</h1>
        <p className="splash-subtitle">
          Making church attendance simple.
        </p>

        <div className="splash-loader">
          <span />
          <span />
          <span />
        </div>

        <p className="splash-loading-text">Preparing your experience...</p>
      </div>
    </div>
  );
}
