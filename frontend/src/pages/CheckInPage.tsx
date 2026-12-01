import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
    Search,
    UserRound,
    CalendarDays,
    MapPin,
    MapPinCheck,
    LoaderCircle,
    CheckCircle2,
    AlertCircle,
    ShieldCheck,
    Clock3,
    X,
    RefreshCw,
} from "lucide-react";

import apiClient from "../api/client";
import "../styles/check-in.css";


interface CheckInService {
    id: string;
    name: string;
    date: string;
    venue: string;
}

interface CheckInMember {
    id: string;
    full_name: string;
}

interface QRValidationResponse {
    valid: boolean;
    message?: string;
    service?: CheckInService;
}

interface CheckInResponse {
    message: string;
    attendance?: {
        id: string;
    };
}

type PageStatus = "loading" | "ready" | "invalid" | "success";

type LocationStatus =
    | "idle"
    | "requesting"
    | "checking"
    | "verified"
    | "failed";

interface APIErrorResponse {
    detail?: unknown;
    message?: unknown;
    token?: unknown;
    member_id?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    accuracy_meters?: unknown;
    accuracy?: unknown;
    location?: unknown;
    service?: unknown;
    attendance?: unknown;
    non_field_errors?: unknown;
}

const formatErrorValue = (value: unknown): string | null => {
    if (typeof value === "string") return value;

    if (Array.isArray(value)) {
        return value.map(formatErrorValue).filter(Boolean).join(" ");
    }

    if (value && typeof value === "object") {
        return Object.values(value)
            .map(formatErrorValue)
            .filter(Boolean)
            .join(" ");
    }

    return null;
};

const getErrorMessage = (error: unknown): string => {
    if (
        typeof error === "object" &&
        error !== null &&
        "response" in error
    ) {
        const response = (
            error as {
                response?: {
                    data?: APIErrorResponse;
                    status?: number;
                };
            }
        ).response;

        const data = response?.data;

        if (data) {
            const fields: unknown[] = [
                data.detail,
                data.message,
                data.token,
                data.member_id,
                data.latitude,
                data.longitude,
                data.accuracy_meters,
                data.accuracy,
                data.location,
                data.service,
                data.attendance,
                data.non_field_errors,
            ];

            for (const field of fields) {
                const message = formatErrorValue(field);

                if (message) return message;
            }
        }

        const status = response?.status;

        if (status === 400) {
            return "The server could not accept your check-in request. Please check your information and try again.";
        }

        if (status === 403) {
            return "Your check-in request was not permitted. Please contact an usher.";
        }

        if (status === 404) {
            return "The requested check-in service could not be found.";
        }

        if (status && status >= 500) {
            return "The attendance server encountered an error. Please try again later.";
        }
    }

    if (error instanceof Error) {
        return error.message;
    }

    return "Something went wrong. Please try again.";
};

const getLocationErrorMessage = (error: unknown): string => {
    if (
        typeof error === "object" &&
        error !== null &&
        "code" in error
    ) {
        const geoError = error as GeolocationPositionError;

        if (geoError.code === 1) {
            return "Location permission was denied. Please allow location access in your browser settings and try again.";
        }

        if (geoError.code === 2) {
            return "Your current location is unavailable. Check your device location settings and try again.";
        }

        if (geoError.code === 3) {
            return "The location request timed out. Please try again.";
        }
    }

    return getErrorMessage(error);
};

const formatServiceDate = (value?: string): string => {
    if (!value) return "Date unavailable";

    const date = new Date(`${value}T00:00:00`);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleDateString("en-GH", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });
};

export default function CheckInPage() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get("token")?.trim() ?? "";

    const [pageStatus, setPageStatus] = useState<PageStatus>("loading");
    const [service, setService] = useState<CheckInService | null>(null);

    const [search, setSearch] = useState("");
    const [members, setMembers] = useState<CheckInMember[]>([]);
    const [selectedMember, setSelectedMember] =
        useState<CheckInMember | null>(null);

    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState("");

    const [submitting, setSubmitting] = useState(false);

    const [locationStatus, setLocationStatus] =
        useState<LocationStatus>("idle");

    const [locationMessage, setLocationMessage] = useState(
        "Your location has not been checked yet.",
    );

    const [error, setError] = useState("");
    const [successMessage, setSuccessMessage] = useState("");

    // Validate the QR token and retrieve its service.
    useEffect(() => {
        let cancelled = false;

        const validateQR = async () => {
            if (!token) {
                setPageStatus("invalid");
                setError(
                    "No QR code token was found. Please scan the service QR code again.",
                );
                return;
            }

            setPageStatus("loading");
            setError("");

            try {
                const response = await apiClient.get<QRValidationResponse>(
                    "/services/qr/validate/",
                    {
                        params: { token },
                    },
                );

                if (cancelled) return;

                if (!response.data.valid || !response.data.service) {
                    setPageStatus("invalid");
                    setError(
                        response.data.message ||
                        "This QR code is invalid or expired.",
                    );
                    return;
                }

                setService(response.data.service);
                setPageStatus("ready");
            } catch (err) {
                if (!cancelled) {
                    setPageStatus("invalid");
                    setError(getErrorMessage(err));
                }
            }
        };

        void validateQR();

        return () => {
            cancelled = true;
        };
    }, [token]);

    // Search active members after the user enters at least two characters.
    useEffect(() => {
        let cancelled = false;

        const query = search.trim();

        const timeoutId = window.setTimeout(() => {
            if (
                query.length < 2 ||
                selectedMember ||
                pageStatus !== "ready"
            ) {
                setMembers([]);
                setSearching(false);
                setSearchError("");
                return;
            }

            setSearchError("");
            setSearching(true);

            const searchMembers = async () => {
                try {
                    const response = await apiClient.get<CheckInMember[]>(
                        "/attendance/check-in/members/",
                        {
                            params: {
                                token,
                                q: query,
                            },
                        },
                    );

                    if (!cancelled) {
                        setMembers(
                            Array.isArray(response.data)
                                ? response.data
                                : [],
                        );
                    }
                } catch (err) {
                    if (!cancelled) {
                        setMembers([]);
                        setSearchError(getErrorMessage(err));
                    }
                } finally {
                    if (!cancelled) {
                        setSearching(false);
                    }
                }
            };

            void searchMembers();
        }, 350);

        return () => {
            cancelled = true;
            window.clearTimeout(timeoutId);
        };
    }, [search, selectedMember, token, pageStatus]);

    const handleSelectMember = (member: CheckInMember) => {
        setSelectedMember(member);
        setSearch(member.full_name);
        setMembers([]);
        setSearchError("");
        setError("");
        setLocationStatus("idle");
        setLocationMessage("Your location has not been checked yet.");
    };

    const handleChangeMember = () => {
        setSelectedMember(null);
        setSearch("");
        setMembers([]);
        setSearchError("");
        setLocationStatus("idle");
        setLocationMessage("Your location has not been checked yet.");
        setError("");
    };

    // Obtain the device's current GPS coordinates.
    const getCurrentPosition = (): Promise<GeolocationPosition> => {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) {
                reject(
                    new Error(
                        "Your browser does not support location services.",
                    ),
                );
                return;
            }

            if (!window.isSecureContext) {
                reject(
                    new Error(
                        "Location services require a secure connection. Use HTTPS or localhost.",
                    ),
                );
                return;
            }

            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true,
                timeout: 20000,
                maximumAge: 0,
            });
        });
    };

    // Request GPS and submit attendance.
    const handleCheckIn = async () => {
        if (!token || !selectedMember || submitting) {
            if (!selectedMember) {
                setError("Please select your name before checking in.");
            }

            return;
        }

        setSubmitting(true);
        setError("");
        setLocationStatus("requesting");
        setLocationMessage("Requesting your current device location...");

        try {
            let position: GeolocationPosition;

            try {
                position = await getCurrentPosition();
            } catch (gpsError) {
                console.error("BROWSER GPS ERROR:", gpsError);

                setLocationStatus("failed");
                setLocationMessage(
                    "Unable to obtain your device location.",
                );
                setError(getLocationErrorMessage(gpsError));
                return;
            }

            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;
            const accuracy = position.coords.accuracy;

            console.log("DEVICE GPS DATA:", {
                latitude,
                longitude,
                accuracy_meters: accuracy,
            });

            // Validate received GPS information.
            if (
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                !Number.isFinite(accuracy) ||
                latitude < -90 ||
                latitude > 90 ||
                longitude < -180 ||
                longitude > 180 ||
                accuracy <= 0
            ) {
                setLocationStatus("failed");
                setLocationMessage(
                    "Invalid GPS information was received.",
                );
                setError(
                    "Your device returned invalid location information. Please try again.",
                );
                return;
            }

            setLocationStatus("checking");

            setLocationMessage(
                `Location received. Accuracy: approximately ${Math.round(
                    accuracy,
                )} metres. Verifying with the church location...`,
            );

            try {
                const payload = {
                    token,
                    member_id: selectedMember.id,
                    latitude,
                    longitude,
                    accuracy_meters: accuracy,
                };

                const response = await apiClient.post<CheckInResponse>(
                    "/attendance/check-in/",
                    payload,
                );

                console.log("CHECK-IN SUCCESS:", response.data);

                setLocationStatus("verified");

                setLocationMessage(
                    "Your location was successfully verified by the church attendance system.",
                );

                setSuccessMessage(
                    response.data.message ||
                    "Your attendance has been recorded successfully.",
                );

                setPageStatus("success");
            } catch (apiError) {
                console.error(
                    "DJANGO CHECK-IN ERROR:",
                    JSON.stringify(
                        {
                            status: (
                                apiError as {
                                    response?: { status?: number };
                                }
                            )?.response?.status,
                            response: (
                                apiError as {
                                    response?: { data?: unknown };
                                }
                            )?.response?.data,
                        },
                        null,
                        2,
                    ),
                );

                setLocationStatus("failed");
                setLocationMessage(
                    "Your GPS was received, but the server could not verify your check-in.",
                );

                setError(getErrorMessage(apiError));
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleRetry = () => {
        if (!submitting && selectedMember) {
            void handleCheckIn();
        }
    };

    if (pageStatus === "loading") {
        return (
            <main className="checkin-page">
                <div className="checkin-loading-card">
                    <LoaderCircle
                        size={38}
                        className="checkin-spinner"
                    />
                    <h2>Preparing check-in</h2>
                    <p>Validating your service QR code...</p>
                </div>
            </main>
        );
    }

    if (pageStatus === "invalid") {
        return (
            <main className="checkin-page">
                <section className="checkin-card checkin-invalid-card">
                    <div className="checkin-brand">
                        <div className="checkin-brand-icon">
                            <img src="/church.png" alt="Church Attend logo" style={{ width: 24, height: 24, objectFit: "contain" }} />
                        </div>
                        <span>ChurchAttend</span>
                    </div>

                    <div className="checkin-status-icon error">
                        <AlertCircle size={34} />
                    </div>

                    <h1>Unable to check in</h1>

                    <p className="checkin-description">
                        This service QR code could not be verified.
                    </p>

                    <div className="checkin-alert error">
                        <AlertCircle size={19} />
                        <span>{error}</span>
                    </div>

                    <p className="checkin-help-text">
                        Please ask a church usher for assistance or scan the
                        current service QR code.
                    </p>
                </section>
            </main>
        );
    }

    if (pageStatus === "success") {
        return (
            <main className="checkin-page">
                <section className="checkin-card checkin-success-card">
                    <div className="checkin-brand">
                        <span>ChurchAttend</span>
                    </div>

                    <div className="checkin-success-icon">
                        <CheckCircle2 size={48} />
                    </div>

                    <h1>Attendance recorded!</h1>

                    <p className="checkin-description">
                        Thank you for joining us, {selectedMember?.full_name}.
                    </p>

                    <div className="checkin-success-details">
                        <div>
                            <span>Member</span>
                            <strong>{selectedMember?.full_name}</strong>
                        </div>

                        <div>
                            <span>Service</span>
                            <strong>{service?.name}</strong>
                        </div>

                        <div>
                            <span>Location</span>
                            <strong>Verified successfully</strong>
                        </div>
                    </div>

                    <div className="checkin-alert success">
                        <CheckCircle2 size={19} />
                        <span>{successMessage}</span>
                    </div>

                    <p className="checkin-help-text">
                        You may now close this page. Have a blessed service!
                    </p>
                </section>
            </main>
        );
    }

    const locationTitle: Record<LocationStatus, string> = {
        idle: "Location permission required",
        requesting: "Requesting location",
        checking: "Verifying location",
        verified: "Location verified",
        failed: "Location verification failed",
    };

    return (
        <main className="checkin-page">
            <section className="checkin-card">
                <div className="checkin-brand">
                    <div className="checkin-brand-icon">
                        <img src="/church.png" alt="Church Attend logo" style={{ width: 24, height: 24, objectFit: "contain" }} />
                    </div>

                    

                    <span className="checkin-secure-label">
                        <ShieldCheck size={14} />
                        Secure check-in
                    </span>
                </div>

                <div className="checkin-heading">
                    <div className="checkin-welcome-icon">
                        <img src="/church.png" alt="Church Attend logo" style={{ width: 28, height: 28, objectFit: "contain" }} />
                    </div>

                    <h1>Welcome to church!</h1>

                    <p>
                        Confirm your identity to record your attendance.
                    </p>
                </div>

                <section className="checkin-service-card">
                    <div className="checkin-section-label">
                        <CalendarDays size={16} />
                        YOUR SERVICE
                    </div>

                    <h2>{service?.name}</h2>

                    <div className="checkin-service-meta">
                        <span>
                            <Clock3 size={15} />
                            {formatServiceDate(service?.date)}
                        </span>

                        {service?.venue && (
                            <span>
                                <MapPin size={15} />
                                {service.venue}
                            </span>
                        )}
                    </div>
                </section>

                {/* Member selection */}
                <section className="checkin-section">
                    <div className="checkin-step-heading">
                        <span className="checkin-step-number">1</span>

                        <div>
                            <h2>Find your name</h2>
                            <p>
                                Search using your name or membership number.
                            </p>
                        </div>
                    </div>

                    {!selectedMember ? (
                        <>
                            <div className="checkin-search-wrapper">
                                <Search size={19} />

                                <input
                                    type="text"
                                    value={search}
                                    placeholder="Enter your name or membership number"
                                    onChange={(event) => {
                                        setSearch(event.target.value);
                                        setError("");
                                        setSearchError("");
                                    }}
                                    autoComplete="off"
                                />

                                {search && (
                                    <button
                                        type="button"
                                        className="checkin-input-clear"
                                        onClick={() => {
                                            setSearch("");
                                            setMembers([]);
                                            setSearchError("");
                                            setError("");
                                        }}
                                        aria-label="Clear search"
                                    >
                                        <X size={17} />
                                    </button>
                                )}
                            </div>

                            {search.trim().length > 0 &&
                                search.trim().length < 2 && (
                                    <p className="checkin-field-hint">
                                        Enter at least two characters.
                                    </p>
                                )}

                            {searching && (
                                <div className="checkin-search-message">
                                    <LoaderCircle
                                        size={17}
                                        className="checkin-spinner"
                                    />
                                    Searching members...
                                </div>
                            )}

                            {!searching && searchError && (
                                <div className="checkin-alert error">
                                    <AlertCircle size={19} />
                                    <span>{searchError}</span>
                                </div>
                            )}

                            {!searching &&
                                !searchError &&
                                search.trim().length >= 2 &&
                                members.length === 0 && (
                                    <div className="checkin-empty-search">
                                        <UserRound size={22} />
                                        <span>
                                            No matching active members found.
                                        </span>
                                        <small>
                                            Check the spelling or ask an usher
                                            for help.
                                        </small>
                                    </div>
                                )}

                            {members.length > 0 && (
                                <div className="checkin-member-results">
                                    {members.map((member) => (
                                        <button
                                            type="button"
                                            key={member.id}
                                            className="checkin-member-option"
                                            onClick={() =>
                                                handleSelectMember(member)
                                            }
                                        >
                                            <span className="checkin-member-avatar">
                                                <UserRound size={19} />
                                            </span>

                                            <span>{member.full_name}</span>

                                            <CheckCircle2 size={18} />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </>
                    ) : (
                        <div className="checkin-selected-member">
                            <div className="checkin-selected-avatar">
                                <UserRound size={23} />
                            </div>

                            <div className="checkin-selected-info">
                                <span>Selected member</span>
                                <strong>{selectedMember.full_name}</strong>
                            </div>

                            <button
                                type="button"
                                onClick={handleChangeMember}
                                aria-label="Change selected member"
                                disabled={submitting}
                            >
                                <X size={18} />
                            </button>
                        </div>
                    )}
                </section>

                {/* Location verification */}
                <section className="checkin-section">
                    <div className="checkin-step-heading">
                        <span className="checkin-step-number">2</span>

                        <div>
                            <h2>Verify your location</h2>
                            <p>
                                Your device location is used to confirm your
                                presence at church.
                            </p>
                        </div>
                    </div>

                    <div
                        className={`checkin-location-card ${locationStatus === "verified" ? "verified" : ""
                            }`}
                    >
                        <div className="checkin-location-icon">
                            {locationStatus === "verified" ? (
                                <MapPinCheck size={24} />
                            ) : locationStatus === "requesting" ||
                                locationStatus === "checking" ? (
                                <LoaderCircle
                                    size={24}
                                    className="checkin-spinner"
                                />
                            ) : (
                                <MapPin size={24} />
                            )}
                        </div>

                        <div>
                            <strong>{locationTitle[locationStatus]}</strong>
                            <p>{locationMessage}</p>
                        </div>
                    </div>

                    <p className="checkin-privacy-note">
                        <ShieldCheck size={15} />
                        Location is checked securely by the church attendance
                        system.
                    </p>
                </section>

                {error && (
                    <div className="checkin-alert error">
                        <AlertCircle size={19} />
                        <span>{error}</span>
                    </div>
                )}

                <button
                    type="button"
                    className="checkin-submit-button"
                    onClick={handleCheckIn}
                    disabled={!selectedMember || submitting}
                >
                    {submitting ? (
                        <>
                            <LoaderCircle
                                size={19}
                                className="checkin-spinner"
                            />
                            {locationStatus === "requesting"
                                ? "Getting your location..."
                                : "Verifying and checking in..."}
                        </>
                    ) : (
                        <>
                            <CheckCircle2 size={19} />
                            Confirm attendance
                        </>
                    )}
                </button>

                {error && selectedMember && (
                    <button
                        type="button"
                        className="checkin-retry-button"
                        onClick={handleRetry}
                        disabled={submitting}
                    >
                        {submitting ? (
                            <LoaderCircle
                                size={18}
                                className="checkin-spinner"
                            />
                        ) : (
                            <RefreshCw size={18} />
                        )}
                        Retry Check-In
                    </button>
                )}

                <p className="checkin-footer">
                    Having trouble? Please ask a church usher for assistance.
                </p>
            </section>
        </main>
    );
}
