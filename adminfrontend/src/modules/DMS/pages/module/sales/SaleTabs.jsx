import React, { useEffect, useMemo, useState } from "react";
import { Tabs } from "antd";
import { FaBoxOpen, FaFileInvoice } from "react-icons/fa";
import { useNavigate, useLocation } from "react-router-dom";
import SaleSouda from "./SaleSouda";
import SaleInvoice from "./SaleInvoice";
import { useAuth } from "../../../../../context/AuthContext";

export const SALES_TAB_DEFINITIONS = [
  {
    id: "souda",
    submoduleKey: "sales_contract",
    label: "Sale Contracts",
    path: "souda",
    Icon: FaBoxOpen,
    Component: SaleSouda,
  },
  {
    id: "saleinvoice",
    submoduleKey: "sales_invoice",
    label: "Sale Invoice",
    path: "saleinvoice",
    Icon: FaFileInvoice,
    Component: SaleInvoice,
  },
];

// The tab pages take no props. Memoised, a re-render of SaleTabs (a tab click sets the active tab and changes the
// route, which is 3-4 renders in a row) no longer re-renders both big pages again each time: the hidden Sale
// Contracts page, with all its rows, was being rebuilt over and over while the Sale Invoice tab was opening.
const TAB_CONTENT = Object.fromEntries(
  SALES_TAB_DEFINITIONS.map((tab) => [tab.id, React.memo(tab.Component)])
);

export default function SaleTabs() {
  const navigate = useNavigate();
  const location = useLocation();
  const { hasPermission, isAdmin } = useAuth();

  // Filter tabs where user has 'view' permission
  const visibleTabs = useMemo(() => {
    return SALES_TAB_DEFINITIONS.filter(
      (tab) => isAdmin || hasPermission(tab.submoduleKey, "view")
    );
  }, [hasPermission, isAdmin]);

  const defaultTab = visibleTabs[0] || SALES_TAB_DEFINITIONS[0];

  const currentSegment = useMemo(() => {
    const cleanedPath = location.pathname.replace(/\/+$/, "");
    const parts = cleanedPath.split("/");
    const lastPart = parts[parts.length - 1] || "";
    return lastPart === "sales" ? "" : lastPart;
  }, [location.pathname]);

  const allowedSegments = useMemo(
    () =>
      new Set(
        visibleTabs.map((tab) =>
          tab.path === "" ? "" : tab.path.toLowerCase()
        )
      ),
    [visibleTabs]
  );

  const derivedActiveTab = useMemo(() => {
    const match =
      visibleTabs.find(
        (tab) =>
          (tab.path === "" && currentSegment === "") ||
          tab.path === currentSegment
      ) || defaultTab;
    return match?.id || "";
  }, [currentSegment, defaultTab, visibleTabs]);

  const [activeKey, setActiveKey] = useState(derivedActiveTab);

  useEffect(() => {
    if (derivedActiveTab && derivedActiveTab !== activeKey) {
      setActiveKey(derivedActiveTab);
    }
  }, [derivedActiveTab, activeKey]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !allowedSegments.has(currentSegment) && defaultTab) {
      const redirectPath =
        defaultTab.path === "" ? "/dms/sales" : `/dms/sales/${defaultTab.path}`;
      navigate(redirectPath, { replace: true });
    }
  }, [allowedSegments, currentSegment, defaultTab, navigate, visibleTabs.length]);

  const handleChange = (key) => {
    const selected = visibleTabs.find((tab) => tab.id === key);
    if (!selected) return;
    setActiveKey(key);
    const destination =
      selected.path === "" ? "/dms/sales" : `/dms/sales/${selected.path}`;
    navigate(destination);
  };

  const tabItems = visibleTabs.map((tab) => {
    const Icon = tab.Icon;
    const Content = TAB_CONTENT[tab.id];
    return {
      key: tab.id,
      label: (
        <>
          <Icon className="inline mr-2 text-amber-500" />{" "}
          <span className="text-amber-500">{tab.label}</span>
        </>
      ),
      children: <Content />,
    };
  });

  return (
    // Fills the screen down to the bottom edge: 5.25rem = the 60px under the navbar + mt-4 (16px) + a small gap.
    // A fixed height (it was 625px) left the lower part of taller screens empty and cut the table in half.
    <div
      className="p-2 mt-4 w-full overflow-auto rounded"
      style={{ height: "calc(100vh - 5.25rem)" }}
    >
      <h1 className="text-2xl font-bold text-amber-800 mb-0">Sales Module</h1>
      <p className="text-amber-700 mb-3">Manage your sales operations and contracts</p>
      {visibleTabs.length > 0 ? (
        <div className="overflow-auto">
          <Tabs
            activeKey={activeKey}
            onChange={handleChange}
            items={tabItems}
            destroyInactiveTabPane={false}
          />
        </div>
      ) : (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
          No submodules are permitted for your account in Sales Module.
        </div>
      )}
    </div>
  );
}
