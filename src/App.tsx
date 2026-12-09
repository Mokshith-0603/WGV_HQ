import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { ProtectedRoute } from "@/components/layout/ProtectedRoute";
import { LoginPage } from "@/pages/LoginPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { TeamPage } from "@/pages/TeamPage";
import { TasksPage } from "@/pages/TasksPage";
import { DriversPage } from "@/pages/DriversPage";
import { MilestonesPage } from "@/pages/MilestonesPage";
import { ComplaintsPage } from "@/pages/ComplaintsPage";
import { AnnouncementsPage } from "@/pages/AnnouncementsPage";
import { MeetingsPage } from "@/pages/MeetingsPage";
import { DocumentsPage } from "@/pages/DocumentsPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { AppAnalyticsPage } from "@/pages/AppAnalyticsPage";
import { ActivityLogsPage } from "@/pages/ActivityLogsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { ProfilePage } from "@/pages/ProfilePage";

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/team" element={<TeamPage />} />
                <Route path="/tasks" element={<TasksPage />} />
                <Route path="/drivers" element={<DriversPage />} />
                <Route path="/milestones" element={<MilestonesPage />} />
                <Route path="/complaints" element={<ComplaintsPage />} />
                <Route path="/announcements" element={<AnnouncementsPage />} />
                <Route path="/meetings" element={<MeetingsPage />} />
                <Route path="/documents" element={<DocumentsPage />} />
                <Route
                  path="/reports"
                  element={
                    <ProtectedRoute minRole="team_lead">
                      <ReportsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/app-analytics" element={<AppAnalyticsPage />} />
                <Route path="/activity-logs" element={<ActivityLogsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/profile" element={<ProfilePage />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
