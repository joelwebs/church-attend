
import {
    useCallback,
    useEffect,
    useState,
    type FormEvent,
    type ChangeEvent,
} from "react";

import {
    Users,
    UserPlus,
    Search,
    RefreshCw,
    UserCheck,
    UserX,
    ChevronLeft,
    ChevronRight,
    X,
    Pencil,
    Archive,
    RotateCcw,
    MoreVertical,
} from "lucide-react";

import {
    getMembers,
    getArchivedMembers,
    createMember,
    updateMember,
    deleteMember,
    restoreMember,
    activateMember,
    deactivateMember,
} from "../api/members";

import type {
    Member,
    MemberFormData,
    PaginatedMembers,
} from "../types/member";

import BackButton from "../components/common/BackButton";
import "../styles/members.css";

function getTodayDate(): string {
    const today = new Date();

    return [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0"),
    ].join("-");
}

const initialFormData: MemberFormData = {
    membership_number: "",
    first_name: "",
    last_name: "",
    other_names: "",
    phone_number: "",
    email: "",
    date_joined: getTodayDate(),
    is_active: true,
};

function generateMembershipNumber(): string {
    const characters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const randomPart = Array.from({ length: 6 }, () =>
        characters[Math.floor(Math.random() * characters.length)]
    ).join("");
    return `CA-${randomPart}`;
}

function isValidMembershipNumber(value: string): boolean {
    return /^CA-[A-Z0-9]{6}$/.test(value);
}

function getErrorMessage(error: unknown): string {
    const err = error as {
        response?: {
            data?: unknown;
        };
        message?: string;
    };

    const data = err.response?.data;

    function formatValue(value: unknown): string {
        if (Array.isArray(value)) {
            return value.map(formatValue).filter(Boolean).join(" ");
        }

        if (value && typeof value === "object") {
            return Object.entries(value as Record<string, unknown>)
                .map(([key, nestedValue]) =>
                    `${key.replaceAll("_", " ")}: ${formatValue(nestedValue)}`
                )
                .join(" ");
        }

        return value == null ? "" : String(value);
    }

    if (data && typeof data === "object") {
        const message = formatValue(data);
        if (message) return message;
    }

    return err.message || "Something went wrong. Please try again.";
}

export default function MembersPage() {
    const [members, setMembers] = useState<Member[]>([]);
    const [search, setSearch] = useState("");
    const [activeSearch, setActiveSearch] = useState("");
    const [page, setPage] = useState(1);
    const [pagination, setPagination] =
        useState<PaginatedMembers | null>(null);
    const [archivedCount, setArchivedCount] = useState(0);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [actionLoading, setActionLoading] = useState<string | null>(null);

    // Active members or archived members
    const [showArchived, setShowArchived] = useState(false);

    // Registration and editing modal
    const [showModal, setShowModal] = useState(false);
    const [editingMember, setEditingMember] = useState<Member | null>(null);
    const [formData, setFormData] =
        useState<MemberFormData>(initialFormData);
    const [registering, setRegistering] = useState(false);
    const [formError, setFormError] = useState("");
    const [openActionMenu, setOpenActionMenu] = useState<string | null>(null);

    const loadMembers = useCallback(
        async (
            searchTerm = activeSearch,
            currentPage = page,
            archived = showArchived
        ) => {
            setLoading(true);
            setError("");

            try {
                const data = archived
                    ? await getArchivedMembers(searchTerm, currentPage)
                    : await getMembers(searchTerm, currentPage);

                setMembers(data.results);
                setPagination(data);

                if (archived) {
                    setArchivedCount(data.count);
                } else {
                    // Keep the archived statistic accurate without loading every record.
                    try {
                        const archivedData = await getArchivedMembers("", 1);
                        setArchivedCount(archivedData.count);
                    } catch {
                        // A failure to load the archive count should not break the member list.
                    }
                }
            } catch {
                setError("Unable to load members. Please try again.");
            } finally {
                setLoading(false);
            }
        },
        [activeSearch, page, showArchived]
    );

    useEffect(() => {
        const timeoutId = window.setTimeout(() => {
            void loadMembers();
        }, 0);

        return () => {
            window.clearTimeout(timeoutId);
        };
    }, [loadMembers]);

    function handleSearch(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPage(1);
        setActiveSearch(search.trim());
    }

    function openCreateModal() {
        setEditingMember(null);
        setFormData({
            ...initialFormData,
            date_joined: getTodayDate(),
            membership_number: generateMembershipNumber(),
        });
        setFormError("");
        setShowModal(true);
    }

    function regenerateMembershipNumber() {
        setFormData((previous) => ({
            ...previous,
            membership_number: generateMembershipNumber(),
        }));
    }

    function openEditModal(member: Member) {
        setEditingMember(member);

        setFormData({
            membership_number: member.membership_number || "",
            first_name: member.first_name,
            last_name: member.last_name,
            other_names: member.other_names || "",
            phone_number: member.phone_number || "",
            email: member.email || "",
            date_joined: member.date_joined,
        });

        setFormError("");
        setShowModal(true);
    }

    function closeModal() {
        if (registering) return;

        setShowModal(false);
        setEditingMember(null);
        setFormError("");
    }

    function handleFormChange(event: ChangeEvent<HTMLInputElement>) {
        const { name, value } = event.target;
        const updatedValue = name === "membership_number"
            ? value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 9)
            : value;

        setFormData((previous) => ({
            ...previous,
            [name]: updatedValue,
        }));

        if (name === "membership_number") {
            setFormError("");
        }
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (registering) return;

        const firstName = formData.first_name.trim();
        const lastName = formData.last_name.trim();

        if (!firstName || !lastName) {
            setFormError("First name and last name are required.");
            return;
        }

        const membershipNumber = formData.membership_number?.trim() || "";
        if (membershipNumber && !isValidMembershipNumber(membershipNumber)) {
            setFormError(
                "Invalid membership number. Use the format CA-XXXXXX (6 uppercase letters or numbers)."
            );
            return;
        }

        setRegistering(true);
        setFormError("");

        const payload: MemberFormData = {
            ...formData,
            membership_number: formData.membership_number?.trim() || "",
            first_name: firstName,
            last_name: lastName,
            other_names: formData.other_names?.trim() || "",
            phone_number: formData.phone_number?.trim() || "",
            email: formData.email?.trim() || "",
            is_active: editingMember ? undefined : true,
        };

        try {
            if (editingMember) {
                await updateMember(editingMember.id, payload);
            } else {
                await createMember(payload);
            }

            setShowModal(false);
            setEditingMember(null);
            setOpenActionMenu(null);
            setSearch("");
            setActiveSearch("");
            setPage(1);

            await loadMembers("", 1, showArchived);
        } catch (err: unknown) {
            setFormError(getErrorMessage(err));
        } finally {
            setRegistering(false);
        }
    }

    async function handleStatusChange(member: Member) {
        const action = member.is_active ? "deactivate" : "activate";

        const confirmed = window.confirm(
            `Are you sure you want to ${action} ${member.full_name}?`
        );

        if (!confirmed) return;

        setActionLoading(member.id);
        setError("");
        setOpenActionMenu(null);

        try {
            if (member.is_active) {
                await deactivateMember(member.id);
            } else {
                await activateMember(member.id);
            }

            await loadMembers();
        } catch {
            setError(`Could not ${action} this member.`);
        } finally {
            setActionLoading(null);
        }
    }

    async function handleArchive(member: Member) {
        const confirmed = window.confirm(
            `Archive ${member.full_name}?\n\nTheir historical records will be preserved.`
        );

        if (!confirmed) return;

        setActionLoading(member.id);
        setError("");
        setOpenActionMenu(null);

        try {
            await deleteMember(member.id);
            await loadMembers();
        } catch {
            setError("Unable to archive this member. Please try again.");
        } finally {
            setActionLoading(null);
        }
    }

    async function handleRestore(member: Member) {
        const confirmed = window.confirm(
            `Restore ${member.full_name} to the members list?`
        );

        if (!confirmed) return;

        setActionLoading(member.id);
        setError("");
        setOpenActionMenu(null);

        try {
            await restoreMember(member.id);
            await loadMembers();
        } catch {
            setError("Unable to restore this member. Please try again.");
        } finally {
            setActionLoading(null);
        }
    }

    function changeView(archived: boolean) {
        setShowArchived(archived);
        setPage(1);
        setSearch("");
        setActiveSearch("");
        setError("");
    }

    const activeCount = members.filter(
        (member) => member.is_active
    ).length;

    const inactiveCount = members.filter(
        (member) => !member.is_active
    ).length;

    return (
        <div className="members-page">
            {/* Header */}
            <div className="members-header">
                <div>
                    <BackButton fallback="/dashboard" />
                    <p className="members-eyebrow">CHURCHATTEND</p>

                    <h1>
                        {showArchived ? "Archived Members" : "Church Members"}
                    </h1>

                    <p>
                        {showArchived
                            ? "View and restore archived church members."
                            : "View and manage registered church members."}
                    </p>
                </div>

                {!showArchived && (
                    <button
                        type="button"
                        className="members-add-button"
                        onClick={openCreateModal}
                    >
                        <UserPlus size={18} />
                        Register Member
                    </button>
                )}
            </div>

            {/* View switcher */}
            <div className="members-view-tabs" role="group" aria-label="Member list views">
                <button
                    type="button"
                    className={!showArchived ? "active" : ""}
                    onClick={() => changeView(false)}
                >
                    <Users size={17} />
                    All Members
                </button>

                <button
                    type="button"
                    className={showArchived ? "active" : ""}
                    onClick={() => changeView(true)}
                >
                    <Archive size={17} />
                    Archived Members
                </button>
            </div>

            {/* Statistics */}
            {!showArchived && (
                <div className="members-stats">
                    <div className="member-stat-card">
                        <div className="member-stat-icon">
                            <Users size={22} />
                        </div>
                        <div>
                            <span>Members on this page</span>
                            <h2>{members.length}</h2>
                        </div>
                    </div>

                    <div className="member-stat-card">
                        <div className="member-stat-icon active">
                            <UserCheck size={22} />
                        </div>
                        <div>
                            <span>Active on this page</span>
                            <h2>{activeCount}</h2>
                        </div>
                    </div>

                    <div className="member-stat-card">
                        <div className="member-stat-icon inactive">
                            <UserX size={22} />
                        </div>
                        <div>
                            <span>Inactive on this page</span>
                            <h2>{inactiveCount}</h2>
                        </div>
                    </div>

                    <div className="member-stat-card">
                        <div className="member-stat-icon archived">
                            <Archive size={22} />
                        </div>
                        <div>
                            <span>Archived members</span>
                            <h2>{archivedCount}</h2>
                        </div>
                    </div>
                </div>
            )}

            {/* Members content */}
            <div className="members-content">
                <form className="members-search" onSubmit={handleSearch}>
                    <div className="members-search-input">
                        <Search size={19} />

                        <input
                            type="search"
                            placeholder={
                                showArchived
                                    ? "Search archived members..."
                                    : "Search members..."
                            }
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>

                    <div className="searchref">
                        <button type="submit">Search</button>

                        <button
                            type="button"
                            className="members-refresh-button"
                            onClick={() => loadMembers()}
                            title="Refresh members"
                        >
                            <RefreshCw size={18} />
                        </button>
                    </div>


                </form>

                {error && <div className="members-error">{error}</div>}

                {loading ? (
                    <div className="members-loading">
                        <RefreshCw className="members-spinner" size={24} />
                        <p>Loading members...</p>
                    </div>
                ) : members.length === 0 ? (
                    <div className="members-empty">
                        {showArchived ? (
                            <Archive size={40} />
                        ) : (
                            <Users size={40} />
                        )}

                        <h3>
                            {showArchived ? "No archived members" : "No members found"}
                        </h3>

                        <p>
                            {activeSearch
                                ? "Try another search term."
                                : showArchived
                                    ? "Archived members will appear here."
                                    : "Register your first church member to get started."}
                        </p>

                        {!showArchived && !activeSearch && (
                            <button
                                type="button"
                                className="members-add-button"
                                onClick={openCreateModal}
                            >
                                <UserPlus size={18} />
                                Register Member
                            </button>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="members-table-wrapper">
                            <table className="members-table">
                                <thead>
                                    <tr>
                                        <th>Member</th>
                                        <th>Phone Number</th>
                                        <th>Date Joined</th>
                                        {!showArchived && <th>Status</th>}
                                        {showArchived && <th>Archived On</th>}
                                        <th>Actions</th>
                                    </tr>
                                </thead>

                                <tbody>
                                    {members.map((member) => (
                                        <tr key={member.id}>
                                            <td data-label="Member">
                                                <div className="member-name">
                                                    <div className="member-avatar">
                                                        {member.first_name.charAt(0).toUpperCase()}
                                                    </div>

                                                    <div>
                                                        <strong id="fullname">{member.full_name}</strong>
                                                        <span>{member.email || "No email"}</span>
                                                    </div>
                                                </div>
                                            </td>


                                            <td id="phone-number" data-label="Phone Number">{member.phone_number || "-"}</td>
                                            <td data-label="Date Joined">{member.date_joined || "-"}</td>

                                            {!showArchived && (
                                                <td data-label="Status">
                                                    <span
                                                        className={`member-status ${member.is_active
                                                            ? "status-active"
                                                            : "status-inactive"
                                                            }`}
                                                    >
                                                        {member.is_active ? "Active" : "Inactive"}
                                                    </span>
                                                </td>
                                            )}

                                            {showArchived && (
                                                <td data-label="Archived On">
                                                    {member.deleted_at
                                                        ? new Date(member.deleted_at).toLocaleDateString()
                                                        : "-"}
                                                </td>
                                            )}

                                            <td data-label="Actions">
                                                <div className="member-action-menu">
                                                    <button
                                                        type="button"
                                                        className="member-menu-trigger"
                                                        aria-label={`Actions for ${member.full_name}`}
                                                        aria-haspopup="menu"
                                                        aria-expanded={openActionMenu === member.id}
                                                        disabled={actionLoading === member.id}
                                                        onClick={() =>
                                                            setOpenActionMenu((current) =>
                                                                current === member.id ? null : member.id
                                                            )
                                                        }
                                                    >
                                                        {actionLoading === member.id ? (
                                                            <RefreshCw size={18} className="members-spinner" />
                                                        ) : (
                                                            <MoreVertical size={20} />
                                                        )}
                                                    </button>

                                                    {openActionMenu === member.id && (
                                                        <div className="member-menu-dropdown" role="menu">
                                                            {showArchived ? (
                                                                <button
                                                                    type="button"
                                                                    role="menuitem"
                                                                    disabled={actionLoading === member.id}
                                                                    onClick={() => void handleRestore(member)}
                                                                >
                                                                    <RotateCcw size={16} />
                                                                    Restore
                                                                </button>
                                                            ) : (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        onClick={() => {
                                                                            setOpenActionMenu(null);
                                                                            openEditModal(member);
                                                                        }}
                                                                    >
                                                                        <Pencil size={16} />
                                                                        Edit
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        disabled={actionLoading === member.id}
                                                                        onClick={() => void handleStatusChange(member)}
                                                                    >
                                                                        {member.is_active ? <UserX size={16} /> : <UserCheck size={16} />}
                                                                        {member.is_active ? "Deactivate" : "Activate"}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        className="danger"
                                                                        disabled={actionLoading === member.id}
                                                                        onClick={() => void handleArchive(member)}
                                                                    >
                                                                        <Archive size={16} />
                                                                        Archive
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination */}
                        <div className="members-pagination">
                            <span>
                                {pagination?.count ?? members.length} total members
                            </span>

                            <div>
                                <button
                                    type="button"
                                    disabled={!pagination?.previous}
                                    onClick={() => setPage((current) => current - 1)}
                                >
                                    <ChevronLeft size={18} />
                                    Previous
                                </button>

                                <span>Page {page}</span>

                                <button
                                    type="button"
                                    disabled={!pagination?.next}
                                    onClick={() => setPage((current) => current + 1)}
                                >
                                    Next
                                    <ChevronRight size={18} />
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Create / Edit Modal */}
            {showModal && (
                <div
                    className="member-modal-overlay"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeModal();
                        }
                    }}
                >
                    <div
                        className="member-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="member-modal-title"
                    >
                        <div className="member-modal-header">
                            <div>
                                <div className="member-modal-icon">
                                    {editingMember ? (
                                        <Pencil size={22} />
                                    ) : (
                                        <UserPlus size={22} />
                                    )}
                                </div>

                                <h2 id="member-modal-title">
                                    {editingMember ? "Edit Member" : "Register New Member"}
                                </h2>

                                <p>
                                    {editingMember
                                        ? "Update this member's information."
                                        : "Add a member to your church records."}
                                </p>
                            </div>

                            <button
                                type="button"
                                className="member-modal-close"
                                onClick={closeModal}
                                disabled={registering}
                                aria-label="Close modal"
                            >
                                <X size={22} />
                            </button>
                        </div>

                        {formError && (
                            <div className="form-error" role="alert">
                                {formError}
                            </div>
                        )}

                        <form onSubmit={handleSubmit}>
                            <div className="member-modal-grid">
                                <div className="form-group">
                                    <label htmlFor="first_name">First Name *</label>
                                    <input
                                        id="first_name"
                                        name="first_name"
                                        value={formData.first_name}
                                        onChange={handleFormChange}
                                        placeholder="Enter first name"
                                        required
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="last_name">Last Name *</label>
                                    <input
                                        id="last_name"
                                        name="last_name"
                                        value={formData.last_name}
                                        onChange={handleFormChange}
                                        placeholder="Enter last name"
                                        required
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="other_names">Other Names</label>
                                    <input
                                        id="other_names"
                                        name="other_names"
                                        value={formData.other_names || ""}
                                        onChange={handleFormChange}
                                        placeholder="Optional"
                                    />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="membership_number">Membership Number</label>
                                    <div className="membership-number-input">
                                        <input
                                            id="membership_number"
                                            name="membership_number"
                                            value={formData.membership_number || ""}
                                            onChange={handleFormChange}
                                            placeholder="CA-XXXXXX"
                                            maxLength={9}
                                        />
                                        {!editingMember && (
                                            <button
                                                type="button"
                                                className="generate-member-key"
                                                onClick={regenerateMembershipNumber}
                                                title="Generate another membership number"
                                            >
                                                <RefreshCw size={16} />
                                                Generate
                                            </button>
                                        )}
                                    </div>
                                    {!editingMember && (
                                        <small className="membership-number-hint">
                                            Generated automatically. You can edit or regenerate it.
                                        </small>
                                    )}
                                </div>

                                <div className="form-group">
                                    <label htmlFor="phone_number">Phone Number</label>
                                    <input
                                        id="phone_number"
                                        name="phone_number"
                                        type="tel"
                                        value={formData.phone_number || ""}
                                        onChange={handleFormChange}
                                        placeholder="e.g. 0241234567"
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="email">Email Address</label>
                                    <input
                                        id="email"
                                        name="email"
                                        type="email"
                                        value={formData.email || ""}
                                        onChange={handleFormChange}
                                        placeholder="Optional"
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="date_joined">Date Joined</label>
                                    <input
                                        id="date_joined"
                                        name="date_joined"
                                        type="date"
                                        value={formData.date_joined || ""}
                                        onChange={handleFormChange}
                                    />
                                </div>
                            </div>

                            <div className="member-modal-actions">
                                <button
                                    type="button"
                                    className="member-modal-cancel"
                                    onClick={closeModal}
                                    disabled={registering}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    className="members-add-button"
                                    disabled={registering}
                                >
                                    {registering
                                        ? "Please wait..."
                                        : editingMember
                                            ? "Save Changes"
                                            : "Register Member"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
