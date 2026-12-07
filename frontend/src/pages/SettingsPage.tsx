
import { useEffect, useState } from "react";
import {
  MapPin,
  LocateFixed,
  Save,
  RotateCcw,
} from "lucide-react";

import {
  getChurchConfiguration,
  updateChurchConfiguration,
  type ChurchConfiguration,
} from "../api/church";

import "../styles/settings.css";
import "../components/common/BackButton"
import BackButton from "../components/common/BackButton";

type SettingsForm = {
  name: string;
  address: string;
  latitude: string;
  longitude: string;
  check_in_radius_meters: number;
  max_gps_accuracy_meters: number;
  is_active: boolean;
};

const initialForm: SettingsForm = {
  name: "",
  address: "",
  latitude: "",
  longitude: "",
  check_in_radius_meters: 100,
  max_gps_accuracy_meters: 50,
  is_active: true,
};

function getErrorMessage(error: unknown): string {
  const apiError = error as {
    response?: {
      data?: Record<string, unknown>;
    };
    message?: string;
  };

  const data = apiError.response?.data;

  if (data?.detail) return String(data.detail);

  if (data) {
    const firstError = Object.values(data)[0];

    if (Array.isArray(firstError)) {
      return String(firstError[0]);
    }

    if (firstError) return String(firstError);
  }

  return apiError.message || "Something went wrong. Please try again.";
}

export default function SettingsPage() {
  const [configuration, setConfiguration] =
    useState<ChurchConfiguration | null>(null);

  const [form, setForm] = useState<SettingsForm>(initialForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);

  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    loadConfiguration();
  }, []);

  async function loadConfiguration() {
    try {
      setLoading(true);
      setError("");
      setSuccess("");

      const data = await getChurchConfiguration();

      if (!data) {
        setConfiguration(null);
        setError(
          "No church configuration exists. Create the initial configuration first."
        );
        return;
      }

      setConfiguration(data);

      setForm({
        name: data.name,
        address: data.address || "",
        latitude: data.latitude,
        longitude: data.longitude,
        check_in_radius_meters: data.check_in_radius_meters,
        max_gps_accuracy_meters: data.max_gps_accuracy_meters,
        is_active: data.is_active,
      });

      setGpsAccuracy(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function handleChange<K extends keyof SettingsForm>(
    field: K,
    value: SettingsForm[K]
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));

    setSuccess("");
    setError("");
  }

  function getCurrentLocation() {
    if (!navigator.geolocation) {
      setError("Your browser does not support location services.");
      return;
    }

    setGettingLocation(true);
    setError("");
    setSuccess("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((previous) => ({
          ...previous,
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
        }));

        setGpsAccuracy(position.coords.accuracy);
        setGettingLocation(false);
      },
      (gpsError) => {
        const messages: Record<number, string> = {
          1: "Location permission denied. Allow location access in your browser.",
          2: "Your current location is unavailable. Try again.",
          3: "Location request timed out. Please try again.",
        };

        setError(messages[gpsError.code] || "Unable to get your location.");
        setGettingLocation(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  }

  const latitude = Number(form.latitude);
  const longitude = Number(form.longitude);

  const hasValidCoordinates =
    form.latitude.trim() !== "" &&
    form.longitude.trim() !== "" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

  const mapUrl = hasValidCoordinates
    ? `https://www.google.com/maps?q=${latitude},${longitude}&z=17&output=embed`
    : "";

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!configuration) return;

    if (!form.name.trim()) {
      setError("Church name is required.");
      return;
    }

    if (
      !form.latitude.trim() ||
      !form.longitude.trim() ||
      !hasValidCoordinates
    ) {
      setError("Enter valid latitude and longitude coordinates.");
      return;
    }

    if (
      form.check_in_radius_meters < 10 ||
      form.check_in_radius_meters > 1000
    ) {
      setError("Check-in radius must be between 10 and 1,000 metres.");
      return;
    }

    if (
      form.max_gps_accuracy_meters < 20 ||
      form.max_gps_accuracy_meters > 200
    ) {
      setError("Maximum GPS accuracy must be between 20 and 200 metres.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      const updated = await updateChurchConfiguration(
        configuration.id,
        {
          name: form.name.trim(),
          address: form.address.trim(),
          latitude: form.latitude,
          longitude: form.longitude,
          check_in_radius_meters: form.check_in_radius_meters,
          max_gps_accuracy_meters: form.max_gps_accuracy_meters,
          is_active: form.is_active,
        }
      );

      setConfiguration(updated);

      setForm({
        name: updated.name,
        address: updated.address || "",
        latitude: updated.latitude,
        longitude: updated.longitude,
        check_in_radius_meters: updated.check_in_radius_meters,
        max_gps_accuracy_meters: updated.max_gps_accuracy_meters,
        is_active: updated.is_active,
      });

      setGpsAccuracy(null);
      setSuccess("Church settings saved successfully.");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
        
      <main className="settings-page">
        <div className="settings-loading">
          Loading church settings...
        </div>
      </main>
    );
  }

  return (
    <main className="settings-page">
        <BackButton/>
      <div className="settings-container">
        <header className="settings-header">
          <div>
            <span className="settings-eyebrow">ADMINISTRATION</span>
            <h1>Church Settings</h1>
            <p>
              Manage your church information and attendance configuration.
            </p>
          </div>

          <img
            src="/church.png"
            alt="Church logo"
            className="settings-header-logo"
          />
        </header>

        {error && (
          <div className="settings-message settings-error">
            {error}
          </div>
        )}

        {success && (
          <div className="settings-message settings-success">
            {success}
          </div>
        )}

        {configuration && (
          <form onSubmit={handleSubmit}>
            <section className="settings-card">
              <div className="settings-card-heading">
                <div>
                  <h2>Church Information</h2>
                  <p>Basic details about your church.</p>
                </div>
              </div>

              <div className="settings-fields">
                <div className="settings-field">
                  <label htmlFor="church-name">Church name</label>
                  <input
                    id="church-name"
                    type="text"
                    value={form.name}
                    onChange={(e) =>
                      handleChange("name", e.target.value)
                    }
                    placeholder="Enter church name"
                    maxLength={200}
                    required
                  />
                </div>

                <div className="settings-field">
                  <label htmlFor="church-address">Church address</label>
                  <input
                    id="church-address"
                    type="text"
                    value={form.address}
                    onChange={(e) =>
                      handleChange("address", e.target.value)
                    }
                    placeholder="Enter church address"
                    maxLength={255}
                  />
                </div>
              </div>
            </section>

            <section className="settings-card">
              <div className="settings-card-heading settings-location-heading">
                <div className="settings-section-icon">
                  <MapPin size={20} />
                </div>

                <div>
                  <h2>Church Location</h2>
                  <p>
                    Set the official GPS coordinates for attendance
                    verification.
                  </p>
                </div>
              </div>

              <div className="settings-map-container">
                {hasValidCoordinates ? (
                  <iframe
                    title="Church location map"
                    src={mapUrl}
                    className="settings-map"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    allowFullScreen
                  />
                ) : (
                  <div className="settings-map-empty">
                    <MapPin size={30} />
                    <strong>Church location not set</strong>
                    <span>
                      Enter valid coordinates or use your current location
                      to display the map.
                    </span>
                  </div>
                )}
              </div>

              <div className="settings-coordinate-heading">
                <div>
                  <h3>GPS Coordinates</h3>
                  <p>
                    These coordinates determine the centre of your
                    church check-in area.
                  </p>
                </div>

                <button
                  type="button"
                  className="settings-gps-button"
                  onClick={getCurrentLocation}
                  disabled={gettingLocation}
                >
                  <LocateFixed size={17} />
                  {gettingLocation
                    ? "Getting location..."
                    : "Use my current location"}
                </button>
              </div>

              <div className="settings-fields">
                <div className="settings-field">
                  <label htmlFor="latitude">Latitude</label>
                  <input
                    id="latitude"
                    type="number"
                    step="any"
                    min="-90"
                    max="90"
                    value={form.latitude}
                    onChange={(e) =>
                      handleChange("latitude", e.target.value)
                    }
                    placeholder="e.g. 5.571445"
                    required
                  />
                  <small>Valid range: -90 to 90</small>
                </div>

                <div className="settings-field">
                  <label htmlFor="longitude">Longitude</label>
                  <input
                    id="longitude"
                    type="number"
                    step="any"
                    min="-180"
                    max="180"
                    value={form.longitude}
                    onChange={(e) =>
                      handleChange("longitude", e.target.value)
                    }
                    placeholder="e.g. -0.275188"
                    required
                  />
                  <small>Valid range: -180 to 180</small>
                </div>
              </div>

              {gpsAccuracy !== null && (
                <p className="settings-gps-note">
                  Your device reported GPS accuracy of approximately{" "}
                  {Math.round(gpsAccuracy)} metres.
                </p>
              )}

              <p className="settings-help">
                Use the GPS button while physically at the church.
                Check the map before saving to make sure the pin is in the
                correct place.
              </p>
            </section>

            <section className="settings-card">
              <div className="settings-card-heading">
                <div>
                  <h2>Attendance Security</h2>
                  <p>Configure the location verification limits.</p>
                </div>
              </div>

              <div className="settings-fields">
                <div className="settings-field">
                  <label htmlFor="radius">
                    Check-in radius (metres)
                  </label>
                  <input
                    id="radius"
                    type="number"
                    min="10"
                    max="1000"
                    value={form.check_in_radius_meters}
                    onChange={(e) =>
                      handleChange(
                        "check_in_radius_meters",
                        Number(e.target.value)
                      )
                    }
                    required
                  />
                  <small>
                    Members must be within this distance of the church.
                    Range: 10–1,000 metres.
                  </small>
                </div>

                <div className="settings-field">
                  <label htmlFor="accuracy">
                    Maximum GPS accuracy (metres)
                  </label>
                  <input
                    id="accuracy"
                    type="number"
                    min="20"
                    max="200"
                    value={form.max_gps_accuracy_meters}
                    onChange={(e) =>
                      handleChange(
                        "max_gps_accuracy_meters",
                        Number(e.target.value)
                      )
                    }
                    required
                  />
                  <small>
                    Minimum setting: 20 metres. Maximum: 200 metres.
                    Lower values require more precise GPS readings.
                  </small>
                </div>
              </div>
            </section>

            <section className="settings-card settings-status-card">
              <div>
                <h2>Church Status</h2>
                <p>
                  Enable or disable this church configuration.
                </p>
              </div>

              <label className="settings-toggle">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    handleChange("is_active", e.target.checked)
                  }
                />
                <span className="settings-toggle-slider" />
                <span className="settings-toggle-text">
                  {form.is_active ? "Active" : "Inactive"}
                </span>
              </label>
            </section>

            <footer className="settings-footer">
              <button
                type="button"
                className="settings-reset-button"
                onClick={loadConfiguration}
                disabled={saving}
              >
                <RotateCcw size={16} />
                Reset changes
              </button>

              <button
                type="submit"
                className="settings-save-button"
                disabled={saving}
              >
                <Save size={16} />
                {saving ? "Saving changes..." : "Save changes"}
              </button>
            </footer>
          </form>
        )}
      </div>
    </main>
  );
}
