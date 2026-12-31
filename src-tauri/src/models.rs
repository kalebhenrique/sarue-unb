use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum PlatformType {
    Sigaa,
    Aprender3,
    Teams,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum FeedItemType {
    Post,
    Assignment,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FeedAttachment {
    pub name: String,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FeedItem {
    pub id: String,
    pub platform: PlatformType,
    pub title: String,
    pub content: String,
    pub course_name: String,
    pub course_code: Option<String>,
    pub author: Option<String>,
    pub item_type: FeedItemType,
    pub created_at: String,
    pub due_date: Option<String>,
    pub is_completed: Option<bool>,
    pub external_url: Option<String>,
    pub attachments: Option<Vec<FeedAttachment>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TeachingPlanScheduleEntry {
    pub start_date: String,
    pub end_date: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TeachingPlanAssessment {
    pub date: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TeachingPlanReference {
    pub material_type: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TeachingPlan {
    pub methodology: Option<String>,
    pub assessment_procedures: Option<String>,
    pub office_hours: Option<String>,
    #[serde(default)]
    pub schedule: Vec<TeachingPlanScheduleEntry>,
    #[serde(default)]
    pub assessments: Vec<TeachingPlanAssessment>,
    #[serde(default)]
    pub basic_references: Vec<TeachingPlanReference>,
    #[serde(default)]
    pub complementary_references: Vec<TeachingPlanReference>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CourseDocument {
    pub id: String,
    pub sigaa_id: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub topic_title: Option<String>,
    pub topic_period: Option<String>,
    pub turma_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CourseDocumentDownloadDto {
    pub base64: String,
    pub filename: String,
    pub mime_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Course {
    pub id: String,
    pub code: String,
    pub name: String,
    pub semester: String,
    pub platform: PlatformType,
    pub professor: Option<String>,
    pub classroom: Option<String>,
    pub schedule: Option<String>,
    #[serde(default)]
    pub class_group: Option<String>,
    pub unread_count: Option<u32>,
    pub pending_assignments_count: Option<u32>,
    pub url: Option<String>,
    #[serde(default)]
    pub absences: Option<u32>,
    #[serde(default)]
    pub max_absences: Option<u32>,
    #[serde(default)]
    pub teaching_plan: Option<TeachingPlan>,
    #[serde(default)]
    pub documents: Vec<CourseDocument>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub items: Vec<FeedItem>,
    pub courses: Vec<Course>,
    pub synced_at: String,
    pub errors: Option<HashMap<PlatformType, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SigaaCreds {
    pub matricula: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Aprender3Creds {
    pub cpf: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TeamsCreds {
    pub is_connected: Option<bool>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TeamsConnectResult {
    pub is_connected: Option<bool>,
    pub email: Option<String>,
    pub items: Vec<FeedItem>,
    pub courses: Vec<Course>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub status: String,
    pub encryption: String,
    pub zero_telemetry: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StudentProfile {
    pub matricula: String,
    pub name: Option<String>,
    #[serde(default)]
    pub cpf: Option<String>,
    pub course: String,
    #[serde(default)]
    pub shift: Option<String>,
    pub level: String,
    pub status: String,
    pub admission_semester: String,
    pub email: Option<String>,
    pub ira: Option<f64>,
    pub mp: Option<f64>,
    pub pending_mandatory_hours: Option<u32>,
    pub pending_elective_hours: Option<u32>,
    pub total_curriculum_hours: Option<u32>,
    pub pending_complementary_hours: Option<u32>,
    pub completed_percentage: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AcademicHistoryPayload {
    pub profile: StudentProfile,
    pub pdf_base64: Option<String>,
    pub pdf_text: Option<String>,
    #[serde(default)]
    pub history_blocked_by_processing: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum RuStatementStatus {
    Ok,
    Processing,
    Unavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RuStatementEntry {
    pub occurred_at: String,
    pub description: String,
    pub amount: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StudentWalletSyncPayload {
    pub ru_token: Option<String>,
    pub ru_valid_until: Option<String>,
    pub ru_card_pdf_base64: Option<String>,
    pub ru_balance: Option<f64>,
    pub ru_group: Option<u32>,
    pub ru_entries: Vec<RuStatementEntry>,
    pub cpf: Option<String>,
    #[serde(default)]
    pub ru_statement_status: Option<RuStatementStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalEvaluation {
    pub sigaa_id: u32,
    pub semester: String,
    pub title: String,
    pub respondent_profile: Option<String>,
    pub distance_learning: bool,
    pub response_starts_on: String,
    pub response_ends_on: String,
    pub answered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalEvaluationChoice {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalEvaluationQuestion {
    pub prompt: String,
    pub field: String,
    pub choices: Vec<InstitutionalEvaluationChoice>,
    pub answer: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalEvaluationTarget {
    pub classroom_sigaa_id: u32,
    pub classroom_label: String,
    pub instructor: String,
    pub questions: Vec<InstitutionalEvaluationQuestion>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalEvaluationComment {
    pub label: String,
    pub field: String,
    pub text: Option<String>,
    pub instructor_field: Option<String>,
    pub instructor_answer: Option<String>,
    pub instructor_choices: Vec<InstitutionalEvaluationChoice>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalQuestionnaire {
    pub evaluation: InstitutionalEvaluation,
    pub instructions: Option<String>,
    pub targets: Vec<InstitutionalEvaluationTarget>,
    pub comments: Vec<InstitutionalEvaluationComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InstitutionalEvaluationSubmitResult {
    pub confirmation: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum EnrollmentFlowKind {
    Summer,
    Regular,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct EnrollmentPeriodStatus {
    pub kind: EnrollmentFlowKind,
    pub is_open: bool,
    pub semester: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct EnrollmentReceiptItem {
    pub discipline_code: String,
    pub discipline_name: String,
    pub class_code: String,
    pub classroom: Option<String>,
    pub schedule_code: Option<String>,
    pub status: String,
    pub is_pending: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct EnrollmentReceipt {
    pub kind: EnrollmentFlowKind,
    pub semester: Option<String>,
    pub receipt_number: Option<String>,
    pub items: Vec<EnrollmentReceiptItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SigaaEnrollmentSnapshot {
    pub regular_period: EnrollmentPeriodStatus,
    pub summer_period: EnrollmentPeriodStatus,
    pub regular_receipt: Option<EnrollmentReceipt>,
    pub summer_receipt: Option<EnrollmentReceipt>,
    #[serde(default)]
    pub regular_receipt_unavailable: bool,
    #[serde(default)]
    pub summer_receipt_unavailable: bool,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SigaaAcademicLink {
    pub id: String,
    pub kind: String,
    pub registration: Option<String>,
    pub description: String,
    pub active: bool,
    pub supported: bool,
}
