import React, { useState } from "react";
import { Button, Popconfirm, Tag, Tooltip, message } from "antd";
import { CheckCircleOutlined, StopOutlined } from "@ant-design/icons";
import { useAuth } from "../../context/AuthContext";
import { approveMaster, setMasterActive } from "../../api/masterApproval";

/**
 * Is a master record active?
 * Most masters expose `is_active` (boolean); CustomerMaster exposes
 * `status` ("Active" / "Inactive") instead.
 */
export const isRecordActive = (record) => {
  if (!record) return false;
  if (typeof record.is_active === "boolean") return record.is_active;
  if (record.is_active !== undefined && record.is_active !== null) {
    return String(record.is_active).toLowerCase() === "true";
  }
  // `status` only counts when it is the Active/Inactive flag (not e.g. an order status)
  const st = String(record.status ?? "").toLowerCase();
  if (st === "active" || st === "inactive") return st === "active";
  return true; // no flag at all -> treat as usable
};

/** Keep only active records (used for dropdowns in transactions). */
export const onlyActive = (list) =>
  (Array.isArray(list) ? list : []).filter(isRecordActive);

/** Status badge: Active / Inactive (Pending Approval) / Inactive */
export function ApprovalStatusTag({ record }) {
  const active = isRecordActive(record);
  if (active) return <Tag color="success">Active</Tag>;
  // Some masters (e.g. transporter) carry is_approved -> tell "pending" from "deactivated"
  const pending = record?.is_approved === false;
  return (
    <Tooltip
      title={
        pending
          ? "Waiting for admin approval"
          : "Deactivated - not available in dropdowns"
      }
    >
      <Tag color={pending ? "warning" : "default"}>
        {pending ? "Inactive (Pending Approval)" : "Inactive"}
      </Tag>
    </Tooltip>
  );
}

/**
 * Admin-only Approve / Deactivate controls for one row.
 *   endpoint  list URL of the master (see MASTER_ENDPOINTS)
 *   id        primary key used by the router (record.id)
 *   onChanged called after a successful change (refetch the list)
 */
export function ApprovalActions({
  record,
  endpoint,
  id,
  onChanged,
  size = "small",
}) {
  const { isAdmin } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!isAdmin) return null;

  const rowId = id ?? record?.id;
  const active = isRecordActive(record);

  const run = async (fn, okText) => {
    try {
      setBusy(true);
      await fn();
      message.success(okText);
      onChanged?.();
    } catch (err) {
      message.error(
        err?.response?.data?.detail ||
          err?.response?.data?.message ||
          "Could not update status",
      );
    } finally {
      setBusy(false);
    }
  };

  if (!active) {
    return (
      <Popconfirm
        title="Approve this record?"
        description="It becomes Active and can be used in dropdowns."
        okText="Approve"
        cancelText="Cancel"
        onConfirm={() =>
          run(() => approveMaster(endpoint, rowId), "Approved successfully")
        }
      >
        <Button
          size={size}
          type="primary"
          icon={<CheckCircleOutlined />}
          loading={busy}
          className="bg-green-600! border-none! hover:bg-green-700!"
        >
          Approve
        </Button>
      </Popconfirm>
    );
  }

  return (
    <Popconfirm
      title="Deactivate this record?"
      description="It will no longer be available in dropdowns."
      okText="Deactivate"
      cancelText="Cancel"
      okButtonProps={{ danger: true }}
      onConfirm={() =>
        run(
          () => setMasterActive(endpoint, rowId, false),
          "Deactivated successfully",
        )
      }
    >
      <Button size={size} danger icon={<StopOutlined />} loading={busy}>
        Deactivate
      </Button>
    </Popconfirm>
  );
}
