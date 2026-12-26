import { Navigate, Route, Routes } from 'react-router-dom';
import RequireAuth from '@/components/layout/RequireAuth';
import DashboardLayout from '@/components/layout/DashboardLayout';
import HomePage from '@/pages/HomePage';
import LoginPage from '@/pages/LoginPage';
import NationalDashboard from '@/pages/NationalDashboard';
import StateDashboard from '@/pages/StateDashboard';
import DistrictDashboard from '@/pages/DistrictDashboard';
import PincodeDashboard from '@/pages/PincodeDashboard';
import SubDistrictDashboard from '@/pages/SubDistrictDashboard';
import CentreDashboard from '@/pages/CentreDashboard';
import DiagnosisOverview from '@/pages/diagnosis/DiagnosisOverview';
import DistrictIntelligence from '@/pages/diagnosis/DistrictIntelligence';
import { MbuNationalPage, MbuDistrictPage } from '@/pages/diagnosis/MbuDashboard';
import { SchemesPage, BackwardPage, AnomalyPage, AuditPage, BiometricPage, MigrationPage, StatePage, StatesIndexPage, DemographicPage, CitizenReportsPage, DistrictRedirect, EnrolmentReviewPage, EvidencePage, ForecastPage, PincodePage, RecommendationsPage, ReportsPage, SettingsPage } from '@/pages/diagnosis/NationalPages';
import DiagnosisAbout from '@/pages/diagnosis/DiagnosisAbout';
import FirstRedirect from '@/components/layout/FirstRedirect';
import VillageCamp, { VillageCampHome } from '@/pages/VillageCamp';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<DashboardLayout />}>
          <Route path="/diagnosis" element={<DiagnosisOverview />} />
          <Route path="/diagnosis/about" element={<DiagnosisAbout />} />
          <Route path="/diagnosis/district" element={<DistrictRedirect />} />
          <Route path="/diagnosis/pincodes" element={<PincodePage />} />
          <Route path="/diagnosis/anomalies" element={<AnomalyPage />} />
          <Route path="/diagnosis/enrolment-review" element={<EnrolmentReviewPage />} />
          <Route path="/diagnosis/biometric" element={<BiometricPage />} />
          <Route path="/diagnosis/demographic" element={<DemographicPage />} />
          <Route path="/diagnosis/migration" element={<MigrationPage />} />
          <Route path="/mbu" element={<MbuNationalPage />} />
          <Route path="/mbu/:key" element={<MbuDistrictPage />} />
          <Route path="/diagnosis/schemes" element={<SchemesPage />} />
          <Route path="/diagnosis/backward" element={<BackwardPage />} />
          <Route path="/diagnosis/forecast" element={<ForecastPage />} />
          <Route path="/diagnosis/citizen-reports" element={<CitizenReportsPage />} />
          <Route path="/diagnosis/evidence" element={<EvidencePage />} />
          <Route path="/diagnosis/recommendations" element={<RecommendationsPage />} />
          <Route path="/diagnosis/reports" element={<ReportsPage />} />
          <Route path="/diagnosis/audit" element={<AuditPage />} />
          <Route path="/diagnosis/settings" element={<SettingsPage />} />
          <Route path="/diagnosis/state" element={<StatesIndexPage />} />
          <Route path="/diagnosis/state/:name" element={<StatePage />} />
          <Route path="/diagnosis/:key" element={<DistrictIntelligence />} />
          <Route path="/village" element={<VillageCampHome />} />
          <Route path="/village/:pin/:name" element={<VillageCamp />} />
          <Route path="/national" element={<NationalDashboard />} />
          <Route path="/state" element={<FirstRedirect level="state" />} />
          <Route path="/state/:code" element={<StateDashboard />} />
          <Route path="/district" element={<FirstRedirect level="district" />} />
          <Route path="/district/:code/:district" element={<DistrictDashboard />} />
          <Route path="/subdistrict" element={<FirstRedirect level="subdistrict" />} />
          <Route path="/subdistrict/:code/:district/:sub" element={<SubDistrictDashboard />} />
          <Route path="/pincode" element={<FirstRedirect level="pincode" />} />
          <Route path="/pincode/:code/:pin" element={<PincodeDashboard />} />
          <Route path="/centre" element={<FirstRedirect level="centre" />} />
          <Route path="/centre/:code/:id" element={<CentreDashboard />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
