// Sidebar.jsx
import { Layout, Menu } from "antd";
import {
  DashboardOutlined,
  FileTextOutlined,
  FileDoneOutlined,
  BookOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { NavLink, useLocation } from "react-router-dom";

const { Sider } = Layout;

// Only the screens that match the admin flow:
// Sale Contract -> Sale Invoice (vehicle / LR / status) -> Ledger.
const menuItems = [
  { key: "/dashboard", label: "Dashboard", icon: <DashboardOutlined /> },
  { key: "/contract", label: "Sale Contracts", icon: <FileTextOutlined /> },
  { key: "/invoices", label: "My Invoices", icon: <FileDoneOutlined /> },
  { key: "/ledger", label: "Ledger", icon: <BookOutlined /> },
  { key: "/profile-settings", label: "Profile Settings", icon: <SettingOutlined /> },
];

export default function Sidebar() {
  const location = useLocation();

  return (
    <Sider width={252} className="bg-white! py-1!">
      <Menu mode="inline" selectedKeys={[location.pathname]}>
        {menuItems.map((item) => (
          <Menu.Item key={item.key} icon={item.icon} className="text-amber-500!">
            <NavLink to={item.key} className="no-underline! text-amber-800! w-full!">
              {item.label}
            </NavLink>
          </Menu.Item>
        ))}
      </Menu>
    </Sider>
  );
}
