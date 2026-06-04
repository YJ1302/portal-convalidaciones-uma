import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import "./index.css";
import App from "./App";
import Landing from "./pages/Landing";
import StaffLogin from "./pages/StaffLogin";
import StudentTracking from "./pages/StudentTracking";
import Dashboard from "./pages/Dashboard";
import RequestDetail from "./pages/RequestDetail";
import NewRequest from "./pages/NewRequest";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />}>
          <Route index element={<Landing />} />
          <Route path="staff" element={<StaffLogin />} />
          <Route path="consulta" element={<StudentTracking />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="requests/new" element={<NewRequest />} />
          <Route path="requests/:id" element={<RequestDetail />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
