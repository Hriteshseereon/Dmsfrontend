import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import PrivateRoute from "../components/PrivateRoute";
import Login from "../components/Login";
import Signup from "../components/Signup";
import Dashboard from "../pages/Dashboard";
import ProfileSettings from "../pages/ProfileSettings";
import Layout from "../pages/Layout";
import Contract from "../pages/Contract";
import Invoices from "../pages/Invoices";
import Ledger from "../pages/Ledger";

export default function AppRouter() {
    const { currentUser } = useAuth();
    const location = useLocation();
    const from = location.state?.from?.pathname || "/dashboard";

    return (
        <Routes>
            {/* Public routes */}
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />

            {/* Protected routes */}
            <Route
                element={
                    <PrivateRoute>
                        <Layout />
                    </PrivateRoute>
                }
            >
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/contract" element={<Contract />} />
                <Route path="/invoices" element={<Invoices />} />
                <Route path="/ledger" element={<Ledger />} />
                <Route path="/profile-settings" element={<ProfileSettings />} />
            </Route>
        </Routes>
    );
}
