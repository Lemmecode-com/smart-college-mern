# NOVAA ERP — Admission Workflow Guide
*Comprehensive Architecture Review, Operational Guide, and Code-Verified Audit*

---

## 1. Overview (In Plain Language)

The **Admission Workflow** is the central engine of the **NOVAA ERP** (Smart College MERN Platform). It handles the complete lifecycle of onboarding an educational institution and registering, verifying, and enrolling students.

In simple terms, the workflow operates in five major chapters:
1. **Platform Setup**: The platform administrator (Super Admin) sets up a new college tenant in the system. The platform automatically generates a unique registration website link (`/#/register/<collegeCode>`) and a QR code for that college.
2. **Campus Configuration**: The college administrator logs in and configures the campus: setting up email services (SMTP) for automated notifications, creating academic departments, defining courses with student intake limits (`maxStudents`), deciding which documents students must upload (such as marksheets and ID proofs via `DocumentConfig`), and establishing fee installment schedules.
3. **Publishing (Setup Completion Gate)**: When all prerequisites are configured (at least one department, course, fee structure, and active email config), the college administrator completes onboarding (`POST /api/college/setup-complete`). This sets `college.setupCompleted = true`, which officially unlocks the public registration portal.
4. **Student Application**: Prospective students scan the QR code or visit the public registration link, fill out the application (personal details, parent details, address, prior academic scores, course selection, and category including `GEN`, `OBC`, `SC`, `ST`, and `EWS`), attach required documents, and submit. The student’s account is created with `PENDING` status; portal login is withheld until approved.
5. **Vetting, Division Assignment & Enrollment**:
   - The college admission team reviews marks and documents. Once mandatory documents are marked `VERIFIED`, the student can be approved, which reserves their seat, generates an institutional enrollment number (`col-CRS2026-0001`), and initializes fee balances.
   - The Head of Department (HOD) creates class timetables, which define class divisions (e.g. 'A', 'B').
   - The admission team assigns approved students to these divisions.
   - Finally, the administrator confirms enrollment, which transitions the student to `ENROLLED` and automatically creates parent portal accounts so parents can monitor attendance, fees, and results.

---

## 2. Roles in the System

Across the entire codebase (`backend/src/utils/constants.js:171-183`), exactly **11 distinct user roles** are defined under `exports.ROLE`. 

Not all 11 roles participate directly in admissions. Here is the exact classification:
- **Active in Admission**: 4 roles
- **Timetable & Division Origin (Indirect)**: 1 role
- **View-Only / Oversight**: 2 roles
- **Auto-Created Consumer**: 1 role
- **Uninvolved in Admission**: 3 roles

### Role Matrix

| Role Name | System Key (`role`) | Participation Type | Key Responsibilities in Admission |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `SUPER_ADMIN` | **Active** | Creates the college tenant, generates the college code, public registration URL, and registration QR code; provisions the initial College Admin account. |
| **College Admin** | `COLLEGE_ADMIN` | **Active** | Executes setup wizard (SMTP, departments, courses, document rules, fee structures, staff); marks setup complete; verifies documents, approves students, assigns divisions, and confirms enrollment. |
| **Admission Officer** | `ADMISSION_OFFICER` | **Active** | Primary operational role for admissions. Reviews registered applicants, approves/rejects documents, triggers student approvals, assigns divisions, and confirms enrollments. |
| **Prospective Student** | `STUDENT` | **Active** | Applies via public registration link/QR code, uploads mandatory certificates, re-uploads rejected documents via one-time secure links, and logs in after approval to pay fees. |
| **Head of Department** | `HOD` | **Division Origin (Indirect)** | Academic departmental head. While excluded from direct applicant approval queues, **the HOD creates class timetables (`POST /api/timetable`), which define the divisions ('A', 'B', 'C')**. Without these timetables, divisions cannot be validated during student enrollment. |
| **Principal** | `PRINCIPAL` | **View-Only / Oversight** | Executive access. Can view pending applicants (`/api/students/registered`), inspect approved registers, view documents, perform document verification, and has backend authorization for bulk division assignment (`/api/students/bulk-assign-division`). Cannot create colleges or fee structures. |
| **Accountant** | `ACCOUNTANT` | **Fees & Billing** | Collects and records offline campus payments (Cash, Cheque, Bank Draft), uploads payment proofs, issues stamped official PDF receipts, and monitors fee balances. |
| **Exam Coordinator** | `EXAM_COORDINATOR` | **View-Only** | Can view approved student rosters (`/api/students/approved-students`) to plan exam seat numbers and schedules. Has no approval or verification permissions. |
| **Parent / Guardian** | `PARENT_GUARDIAN` | **Auto-Created Consumer** | Does not apply or approve. Accounts are **automatically created** upon student enrollment confirmation (`parentCreation.service.js`) to monitor fees, attendance, and grades. |
| **Teacher** | `TEACHER` | **Not Involved** | Manages timetable slots, classroom attendance sessions, and student internal marks. Excluded from admission operations. |
| **Platform Support** | `PLATFORM_SUPPORT` | **Not Involved** | Customer support role managing platform-level inquiry tickets. Excluded from campus admissions. |

---

## 3. End-to-End Workflow Diagram

```mermaid
flowchart TD
    subgraph SuperAdmin["1. Super Admin (Platform)"]
        SA1["Create College<br/>POST /api/master/create/college"]
        SA2["Auto-Generate Code, URL & QR Document"]
        SA3["Provision College Admin User & Dispatch Welcome Email"]
        SA1 --> SA2 --> SA3
    end

    subgraph CollegeAdmin["2. College Setup Wizard (College Admin)"]
        CA1["Login & Change Temporary Password"]
        CA2["Setup SMTP Email Config"]
        CA3["Create Academic Departments"]
        CA4["Create Courses (Capacity, Duration, Semesters)"]
        CA5["Configure Document Rules (Mandatory/Optional)"]
        CA6["Create Fee Structures (Course, Category, Academic Year)"]
        CA7["Create Staff Accounts (Admission Officers, HODs, Accountants)"]
        CA1 --> CA2 --> CA3 --> CA4 --> CA5 --> CA6 --> CA7
    end

    subgraph Publishing["3. Publish College (Setup Completion Gate)"]
        P1["Verify 4 Minimum Prerequisites<br/>POST /api/college/setup-complete"]
        P2["College Live (setupCompleted = true)"]
        P3["Public Registration Unlocked"]
        P1 --> P2 --> P3
    end

    subgraph StudentReg["4. Student Registration (Public)"]
        ST1["Student Visits /#/register/:collegeCode or Scans QR"]
        ST2["Fills Multi-Step Application (Personal, Parent, Academic, Category: GEN/OBC/SC/ST/EWS)"]
        ST3["Uploads Documents (Client & Server Validation)"]
        ST4["Submits: User Created + Student Created (Status: PENDING)"]
        ST1 --> ST2 --> ST3 --> ST4
    end

    subgraph Verification["5. Review & Document Verification"]
        V1["Admission Officer / Admin Opens Pending Approvals"]
        V2{"Verify Documents?"}
        V3["Approve Document<br/>Status: VERIFIED"]
        V4["Reject Document<br/>Generates 72h Token + Email"]
        V5["Student Re-uploads via /#/reupload-document/:token"]
        V1 --> V2
        V2 -- "Pass" --> V3
        V2 -- "Fail" --> V4
        V4 --> V5 --> V1
    end

    subgraph Approval["6. Admission Approval Gate"]
        AP1["Trigger Approve<br/>PUT /api/students/:id/approve"]
        AP2{"Check 3 Gates:<br/>1. Docs Verified?<br/>2. Course Capacity OK?<br/>3. Fee Structure Matches (Year + Cat)?"}
        AP3["Generate Enrollment No: col-CRS2026-0001"]
        AP4["Initialize StudentFee Record"]
        AP5["Student Status -> APPROVED<br/>Dispatch Offer Email with Enrollment No"]
        AP1 --> AP2
        AP2 -- "Yes" --> AP3 --> AP4 --> AP5
    end

    subgraph TimetableSetup["7. HOD Timetable & Division Creation"]
        H1["HOD Logs in to Department"]
        H2["Creates Timetable Defining Divisions (e.g. 'A', 'B')<br/>POST /api/timetable"]
        H1 --> H2
    end

    subgraph Enrollment["8. Division Assignment & Final Enrollment"]
        EN1["Fetch Divisions: GET /api/timetable/course/:id/divisions"]
        EN2["Assign Division to Student (Single / Bulk Assign)"]
        EN3["Confirm Enrollment<br/>PUT /api/students/:id/confirm-enrollment"]
        EN4["Student Status -> ENROLLED"]
        EN5["Auto-Create Parent Accounts & Dispatch Credentials"]
        EN1 --> EN2 --> EN3 --> EN4 --> EN5
    end

    subgraph Fees["9. Fee Payment & Academic Activation"]
        F1{"Payment Mode?"}
        F2["Online Payment via Stripe / Razorpay"]
        F3["Offline Payment to Accountant (Cash/Cheque/DD)"]
        F4["Generate Authoritative Tax-Compliant PDF Receipt"]
        F5["Student Accesses Classes, Attendance & Timetable"]
        EN4 --> F1
        F1 -- "Online" --> F2 --> F4
        F1 -- "Offline" --> F3 --> F4
        F4 --> F5
    end

    SuperAdmin --> CollegeAdmin
    CollegeAdmin --> Publishing
    Publishing --> StudentReg
    StudentReg --> Verification
    V3 --> Approval
    H2 -.-> EN1
    Approval --> EN2
    EN5 --> Fees
```

---

## 4. Step-by-Step Implementation Guide

### Step 4.1: Setting Up the College (Super Admin)
* **File Reference**: `backend/src/controllers/master.controller.js` (`createCollege`), `backend/src/models/college.model.js`
* **Route**: `POST /api/master/create/college` (UI: `frontend/src/pages/dashboard/Super-Admin/CreateNewCollege.jsx`)
* **What happens**:
  1. Super Admin enters college name, unique code, official email, phone, campus address, established year, and initial College Admin credentials.
  2. The system checks uniqueness of `collegeCode`, `collegeEmail`, and `adminEmail`.
  3. The system executes `generateCollegeQR(collegeCode)` (`backend/src/utils/qrGenerator.js`), which produces:
     - Public URL: `/#/register/<collegeCode>`
     - QR image stored in GridFS/Storage as a `registration_qr` document.
  4. The system creates the `College` document with `setupCompleted: false`, provisions the `COLLEGE_ADMIN` account with `mustChangePassword: true`, and sends a welcome email containing initial login credentials.

### Step 4.2: College Setup Wizard (College Admin)
* **File Reference**: `backend/src/controllers/college.controller.js` (`getSetupStatus`), `frontend/src/pages/dashboard/College-Admin/CollegeSetupWizard.jsx`
* **Route**: `GET /api/college/setup-status`
* **Wizard Sequence**:
  1. **Configure Email (SMTP)**: `POST /api/college-email-config` (`collegeEmailConfig.controller.js`). Mandatory for sending offer letters, OTPs, password resets, and fee receipts.
  2. **Add Departments**: `POST /api/departments` (`department.controller.js`). Defines academic departments (e.g. Computer Science, Mechanical).
  3. **Add Courses**: `POST /api/courses` (`course.controller.js`). Configures program level (`UG`, `PG`, `DIPLOMA`, `PHD`), duration (semesters and years), and **maximum capacity** (`maxStudents`).
  4. **Configure Document Requirements**: `PUT /api/document-config/admin/college` (`documentConfig.controller.js`). Configures upload slots (e.g. 10th marksheet, 12th marksheet, caste certificate), file format whitelists (`pdf`, `jpg`, `png`), file size caps, and mandatory flags.
  5. **Create Fee Structures**: `POST /api/fee-structure` (`feeStructure.controller.js`). Specifies tuition, lab, sports, and library fees with installment payment schedules mapped to Course, Category (`GEN`, `OBC`, `SC`, `ST`, `EWS`), and Academic Year (e.g. `2026-2027`).
  6. **Add Staff Accounts**: `POST /api/staff` (`staff.controller.js`). Creates user accounts for `ADMISSION_OFFICER`, `HOD`, and `ACCOUNTANT`.

### Step 4.3: Publishing the College (Setup Completion Gate)
* **File Reference**: `backend/src/controllers/master.controller.js` (`markSetupComplete`)
* **Route**: `POST /api/college/setup-complete`
* **Exact Prerequisite Checks**:
  The system queries MongoDB in parallel and blocks completion if any prerequisite count is zero:
  ```javascript
  const [deptCount, courseCount, feeCount, emailConfig] = await Promise.all([
    Department.countDocuments({ college_id: collegeId }),
    Course.countDocuments({ college_id: collegeId }),
    FeeStructure.countDocuments({ college_id: collegeId }),
    CollegeEmailConfig.getActiveConfig(collegeId),
  ]);
  ```
  If any prerequisite is missing, the API rejects with HTTP 400 `SETUP_INCOMPLETE`:
  `"Cannot finish setup. Please complete: [missing items]"`.
* **When Passed**: `College.setupCompleted` is set to `true`. This unlocks the public registration endpoint.

### Step 4.4: Public Student Registration
* **File Reference**: `backend/src/controllers/student.controller.js` (`registerStudent`), `frontend/src/pages/auth/StudentRegister.jsx`
* **Route**: `POST /api/students/register/:collegeCode` (Public, multipart/form-data)
* **Execution Steps**:
  1. Candidate scans the QR code or visits `/#/register/:collegeCode`.
  2. **Setup Completion Enforcement**: The backend verifies `college.setupCompleted === true`. If setup is incomplete, the request is rejected with HTTP 400 `COLLEGE_SETUP_INCOMPLETE` (`"College admissions are not open yet. Setup is still in progress."`).
  3. Form fetches dynamic requirements via `GET /api/document-config/:collegeCode`.
  4. Candidate completes application sections: Personal info, Parent info, Address, Academic history, Department & Course selection, Category (`GEN`, `OBC`, `SC`, `ST`, `EWS`), and Document file attachments.
  5. **Backend Validations**:
     - Resolves college via `collegeService.findCollegeByCode`.
     - Verifies Department and Course exist and are `ACTIVE`.
     - Validates category against `['GEN', 'OBC', 'SC', 'ST', 'EWS', 'OTHER']`.
     - Validates attached files against `DocumentConfig` (extension and MIME check).
     - Checks mandatory documents (skips category certificate if category is `GEN`).
     - Verifies email uniqueness across `User` and `Student` collections.
  6. **Creation & Safeguards**:
     - Creates `User` account with role `STUDENT` and hashes password.
     - Creates `Student` record with status `"PENDING"`.
     - If student record creation fails, the newly created User is automatically deleted (rollback) to prevent orphaned auth accounts.
     - Saves document records with `verificationStatus: "PENDING"`.
     - Sends registration acknowledgement email.

### Step 4.5: Review & Document Verification
* **File Reference**: `backend/src/controllers/documentVerification.controller.js` (`verifyStudentDocument`, `rejectStudentDocument`), `backend/src/controllers/publicDocument.controller.js`
* **Routes**:
  - `PUT /api/students/:id/documents/:docId/verify`
  - `PUT /api/students/:id/documents/:docId/reject`
  - Public re-upload: `POST /api/public/documents/reupload/:token`
* **Execution**:
  - Admission Officer or College Admin inspects marksheets and certificates.
  - **Verify**: Sets `verificationStatus = "VERIFIED"`, logs security audit trail.
  - **Reject**: Requires a rejection reason. The system generates a cryptographic 72-hour re-upload token (`crypto.randomBytes(32)`), updates `document.reuploadToken`, and emails the student a secure re-upload link (`/#/reupload-document/:token`).
  - **Re-upload without Login**: Because students with `PENDING` status cannot log in to the portal (blocked with `ACCOUNT_PENDING_APPROVAL`), the student uploads the replacement document through the public token link (`ReuploadDocument.jsx`).

### Step 4.6: Admission Approval
* **File Reference**: `backend/src/controllers/studentApproval.controller.js` (`approveStudent`, `bulkApproveStudents`)
* **Route**: `PUT /api/students/:studentId/approve`
* **Validation Gates**:
  1. **Document Verification Gate**: Calls `DocumentService.getUnverifiedRequiredDocumentTypes(collegeId, studentId)`. If any document configured as mandatory is not `VERIFIED`, rejects with HTTP 400 `DOCUMENTS_NOT_VERIFIED`.
  2. **Course Capacity Gate**: Counts active students with status `APPROVED`, `ENROLLED`, `OFFER_MADE`, or `SEAT_CONFIRMED`. If count $\ge$ `Course.maxStudents`, rejects with HTTP 409 `CAPACITY_REACHED`.
  3. **Fee Structure Gate (Academic Year Priority Matching)**:
     - The system resolves fee structure by checking the student's `admissionYear` first (`YYYY-YYYY`), then `currentAcademicYear`, then active fallback without year.
     - If student category is `OTHER`, it falls back to `GEN`.
     - If no matching fee structure exists, rejects with HTTP 404 `FEE_STRUCTURE_NOT_FOUND`.
* **Execution**:
  - Initializes `StudentFee` with installments, base amount, and GST calculations.
  - Generates unique Enrollment Number: `${college.code}-${course.code}${admissionYear}-${0001}` (e.g. `nov-CSE2026-0001`).
  - Sets student status to `"APPROVED"`.
  - Dispatches Admission Offer Email with enrollment number and portal login URL.

### Step 4.7: Division Assignment & Final Enrollment
* **File References**:
  - Timetable / Division source: `backend/src/controllers/timetable.controller.js` (`createTimetable`, `getCourseDivisions`)
  - Division assignment: `backend/src/controllers/student.controller.js` (`updateStudent`, `bulkAssignDivision`)
  - Enrollment confirmation: `backend/src/controllers/studentApproval.controller.js` (`confirmEnrollment`)
  - Parent account creation: `backend/src/services/parentCreation.service.js` (`createParentUsers`)
* **Routes**:
  - Get course divisions: `GET /api/timetable/course/:courseId/divisions`
  - Single student division update: `PUT /api/students/:id` (`COLLEGE_ADMIN`, `ADMISSION_OFFICER`)
  - Bulk division assignment: `POST /api/students/bulk-assign-division` (`COLLEGE_ADMIN`, `ADMISSION_OFFICER`, `PRINCIPAL`)
  - Confirm enrollment: `PUT /api/students/:studentId/confirm-enrollment` (`COLLEGE_ADMIN`, `ADMISSION_OFFICER`)
* **Execution**:
  1. **Division Establishment**: HOD creates timetable (`POST /api/timetable`), creating divisions (e.g. 'A', 'B') for that course.
  2. **Division Assignment**:
     - Single assignment validates division against `Timetable.findOne({ college_id, course_id, division })`.
     - Bulk assignment updates multiple approved students at once.
     - *(Operational Note: In `ApproveStudents.jsx`, use Bulk Assignment due to Issue #592 in the single-student modal).*
  3. **Division Guard at Confirmation**: `confirmEnrollment` verifies that `student.division` is set. If missing, rejects with HTTP 400 `DIVISION_NOT_ASSIGNED`.
  4. **Status Transition**: Sets `student.status = "ENROLLED"`, records enrollment timestamps.
  5. **Parent Account Provisioning**: Calls `parentCreationService.createParentUsers(student)`. If parent emails were provided, creates `User` accounts with role `PARENT_GUARDIAN`, links them via `ParentGuardian` documents, and emails credentials to parents. If emails were omitted, returns an informative warning in the API response payload.

### Step 4.8: Fee Collection & Receipting
* **File Reference**: `backend/src/controllers/student.payment.controller.js`, `backend/src/controllers/admin.payment.controller.js`, `backend/src/controllers/admin.receipt.controller.js`
* **Execution**:
  - **Online**: Enrolled student logs in, navigates to `/student/fees`, and pays installments via Stripe or Razorpay.
  - **Offline**: Accountant opens `/accountant/record-payment`, selects student, inputs payment mode (Cash, Cheque, DD), transaction reference, and uploads proof.
  - **Receipt Generation**: Calling `/api/admin-payment/receipt/:installmentId` or `/api/student-payment/receipt/:installmentId` produces an authoritative, tax-compliant PDF receipt complete with GSTIN breakdown and QR verification code.

---

## 5. Answers to Detailed Code Architecture Questions

### Q1: Capacity check — does it happen at approval or enrollment? Which statuses count?
* **Happens at**: **Approval time** (`approveStudent` and `bulkApproveStudents` in `backend/src/controllers/studentApproval.controller.js:105-117`). It does **not** happen at `confirmEnrollment`.
* **Statuses counted**: Exactly four statuses are counted toward `Course.maxStudents`:
  `["APPROVED", "ENROLLED", "OFFER_MADE", "SEAT_CONFIRMED"]`.

### Q2: Enrollment number — what is the exact format? Course or Department code? Case of college code?
* **File Reference**: `backend/src/controllers/studentApproval.controller.js:188-199`, `backend/src/models/college.model.js:19`
* **Exact Format**: `${collegeData.code}-${courseData.code}${student.admissionYear}-${String(sequence).padStart(4, "0")}`
* **Code used**: It uses the **Course code** (`courseData.code`), NOT the Department code.
* **Case**: The college code is stored in **lowercase** (enforced by `lowercase: true` in `college.model.js`).
* **Example**: For college code `"nov"`, course code `"CSE"`, year `2026`, and sequence `1`, the generated enrollment number is `nov-CSE2026-0001`.

### Q3: Category — what categories are allowed? Is there a mismatch? Must a fee structure exist for every category?
* **Registration Form allows**: `['GEN', 'OBC', 'SC', 'ST', 'EWS', 'OTHER']` (`student.validator.js:160` and `StudentRegister.jsx`).
* **Fee Structure schema allows**: `['GEN', 'OBC', 'SC', 'ST', 'EWS']` (`feeStructure.model.js:30`).
* **Mismatch Resolution**:
  1. `EWS` is fully supported across constants, validators, fee structures, and the registration UI (resolved in Issue #590).
  2. `OTHER` is accepted during student registration. The approval code handles this via an explicit fallback (`studentApproval.controller.js:143-146`): if a student registered as `OTHER`, it queries for a `GEN` fee structure.
* **Must fee structure exist for every category?**: **Yes.** If an `OBC`, `SC`, `ST`, or `EWS` student applies, `approveStudent` queries `FeeStructure` for that specific category. If the college only created a `GEN` fee structure, approval fails with `404 FEE_STRUCTURE_NOT_FOUND`.

### Q4: How do Fee Structure academicYear and student's Admission Year relate? Which fee structure is picked?
* **File Reference**: `backend/src/controllers/studentApproval.controller.js:148-185, 470-505`
* **Resolution (Issue #588)**: The system enforces priority matching:
  1. Matches student's `admissionYear` first (formatted as `${year}-${year+1}`, e.g. `"2026-2027"`).
  2. Falls back to `currentAcademicYear`.
  3. Falls back to an active fee structure without an `academicYear` specified.
  4. Falls back to the latest active fee structure.
  This ensures that new applicants receive their admission year's fee schedule rather than older historical rates.

### Q5: Can students register through /register/:collegeCode BEFORE setup-complete is done?
* **File Reference**: `backend/src/controllers/student.controller.js:304-311`
* **Answer**: **No. Registration is strictly blocked.**
* **Enforcement (Issue #589)**: `registerStudent` checks `college.setupCompleted === true`. If `false`, it rejects with HTTP 400 `COLLEGE_SETUP_INCOMPLETE` (`"College admissions are not open yet. Setup is still in progress."`).

### Q6: Can a student with PENDING status log in and re-upload a rejected document?
* **File Reference**: `backend/src/controllers/auth.controller.js:274-281`, `backend/src/controllers/documentVerification.controller.js:179-212`, `backend/src/controllers/publicDocument.controller.js:15-137`
* **Answer**: **No, they cannot log in.** In `auth.controller.js:275`, attempting login with `status === "PENDING"` throws HTTP 403 `ACCOUNT_PENDING_APPROVAL`.
* **Re-upload Mechanism**: When a document is rejected, the system generates a secure 72-hour one-time cryptographic token and emails the student a direct re-upload link: `/#/reupload-document/:token`. The student re-uploads via the public page (`ReuploadDocument.jsx`) without logging in. Admins can also upload on the student's behalf via `POST /api/students/:id/documents/:type/admin-upload`.

### Q7: Is there a flow to reject a whole application or waitlist a student?
* **File Reference**: `backend/src/controllers/studentApproval.controller.js:592-719`, `backend/src/utils/constants.js:23-33`
* **Application Rejection**: **Yes.** `PUT /api/students/:studentId/reject` sets `student.status = "REJECTED"`, records the rejection reason, sets `canReapply`, dispatches an automated rejection email, and creates an in-app notification.
* **Waitlist**: **No waitlist exists.** The codebase does not have a `WAITLIST` status in `STUDENT_STATUS` or queueing logic. When capacity is reached, approval fails with `CAPACITY_REACHED`.

### Q8: Is fee payment required before ENROLLED status?
* **File Reference**: `backend/src/controllers/studentApproval.controller.js:754-763`
* **Answer**: **No.** In `confirmEnrollment`, the code checks `studentFee.paidAmount < studentFee.totalFee * 0.25`, but the block is non-blocking with a comment: `// Allow enrollment even without 25% payment for now (can be enforced later)`. The transition to `ENROLLED` proceeds regardless of payment status.

### Q9: Are parent accounts created if parent email is missing?
* **File Reference**: `backend/src/services/parentCreation.service.js:37,105`, `backend/src/controllers/studentApproval.controller.js:872-876`
* **Answer**: **No.** `createParentUsers` explicitly checks if `student.fatherEmail` / `student.motherEmail` is provided. If missing, parent user creation is safely skipped.
* **Feedback (Issue #591)**: The service returns a descriptive warning, and `confirmEnrollment` exposes it in the API response so the admin dashboard can display an informative toast.

### Q10: What are the defaults if document configuration was never set up?
* **File Reference**: `backend/src/controllers/student.controller.js:220-250`, `backend/src/services/document.service.js:324-345`
* **Registration**: Falls back to 4 legacy file fields: `sscMarksheet` (10th), `hscMarksheet` (12th), `passportPhoto`, and `categoryCertificate`. None are validated as mandatory.
* **Approval**: `DocumentService.getRequiredDocumentTypes` returns an empty array `[]`. Consequently, the document verification gate passes freely without requiring any documents to be verified.

### Q11: What does "offer credentials" mean, given the student sets a password at registration?
* **File Reference**: `backend/src/controllers/student.controller.js:346-353`, `backend/src/services/email.service.js:530-585`
* **Answer**: The student **already set their login password** during registration. The phrase "offer credentials" refers to their **newly assigned institutional Enrollment Number** (`enrollmentNumber`), which is generated at approval time. The offer email instructs students to log in with their existing password and highlights their official enrollment number.

### Q12: Role audit — active vs view-only vs auto-created
See **Section 2 (Roles Matrix)** above for the complete breakdown of all 11 roles.

---

## 6. Audit of Previous Draft & Corrections

A rigorous comparison between earlier draft assumptions and the actual codebase revealed significant inaccuracies that have now been corrected:

| Item | Previous Draft Claim | Actual Code Reality | Verified File Reference |
| :--- | :--- | :--- | :--- |
| **1. Enrollment Number Format** | Claimed uppercase format with department code: `NOVAA-CSE2026-0001` | Uses lowercase college code and **Course code**, not department code: `nov-CSE2026-0001` | `studentApproval.controller.js:188-193`, `college.model.js:19` |
| **2. Offer Credentials** | Claimed the offer email generates and sends new student login credentials | Password is created by the student during registration. Offer email delivers the **Enrollment Number** and login link | `student.controller.js:346`, `email.service.js:578` |
| **3. Publishing Requirement** | Claimed students can register before setup completion | Public registration is **strictly blocked** with `400 COLLEGE_SETUP_INCOMPLETE` until `setupCompleted === true` | `student.controller.js:304-311` (Issue #589) |
| **4. Fee Academic Year Query** | Assumed query ignores `academicYear` | Priority matching enforced: student's `admissionYear` first, then `currentAcademicYear`, then fallback | `studentApproval.controller.js:148-185` (Issue #588) |
| **5. Pending Student Document Upload** | Stated that students log in to the portal to re-upload rejected documents | `PENDING` students are blocked from login (`ACCOUNT_PENDING_APPROVAL`). Re-uploads occur via public 72h token link | `auth.controller.js:275`, `publicDocument.controller.js:15` |
| **6. Mandatory Fee Before Enrollment** | Stated student must pay fee before transitioning to `ENROLLED` | 25% payment check is non-blocking; students can enroll with zero payment | `studentApproval.controller.js:760-762` |
| **7. Total System Roles** | Informally cited 7 roles | There are exactly **11 roles** defined in `ROLE` constants | `backend/src/utils/constants.js:171-183` |
| **8. EWS Reservation Category** | Stated students cannot register as EWS | EWS is fully supported in constants, registration validator, and UI dropdown | `constants.js:75`, `student.validator.js:160` (Issue #590) |
| **9. Parent Creation Feedback** | Stated parent accounts fail silently without feedback | Warning message returned in API payload and shown as toast in UI when emails omitted | `parentCreation.service.js:270` (Issue #591) |

---

## 7. Failure Modes, Guards, and System Defenses

| Failure Mode / Guard | HTTP Code & Error Code | Triggering Condition | Enforced In File & Line | System Response & User Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **Prerequisites Missing at Publish** | `400 SETUP_INCOMPLETE` | College Admin attempts setup completion when departments, courses, fee structures, or SMTP are 0 | `master.controller.js:650` | Blocks completion; returns list of specific missing items to complete. |
| **Unpublished College Registration** | `400 COLLEGE_SETUP_INCOMPLETE` | Student attempts public registration before college setup wizard is completed (`setupCompleted === false`) | `student.controller.js:305` | Blocks registration with `"College admissions are not open yet. Setup is still in progress."`. |
| **Duplicate Student Email** | `409 DUPLICATE_EMAIL` | Student registers with an email already present in `User` or `Student` collection | `student.controller.js:347` | Blocks registration with `"Student already registered with this email"`. |
| **Unverified Documents at Approval** | `400 DOCUMENTS_NOT_VERIFIED` | Admin/Officer approves student before all mandatory documents in `DocumentConfig` are verified | `studentApproval.controller.js:126` | Blocks approval; requires verifying all required marksheets in review screen first. |
| **Missing Fee Structure at Approval** | `404 FEE_STRUCTURE_NOT_FOUND` | Student approved, but no fee structure exists for their course, category, and academic year | `studentApproval.controller.js:195` | Blocks approval; directs admin to create Fee Structure for course, category & year. |
| **Intake Capacity Exceeded** | `409 CAPACITY_REACHED` | Active students (`APPROVED`, `ENROLLED`, etc.) reach `Course.maxStudents` | `studentApproval.controller.js:112` | Blocks approval with `"Admission capacity reached for this course"`. |
| **Invalid Division Assignment** | `400 INVALID_DIVISION` | Admin assigns a division not present in active timetables for that course | `student.controller.js:520` | Blocks assignment; requires HOD to create timetable for division first. |
| **Missing Division at Enrollment** | `400 DIVISION_NOT_ASSIGNED` | Admin confirms enrollment for student whose `division` field is null/empty | `studentApproval.controller.js:770` | Blocks enrollment with `"Student must have a division assigned before enrollment"`. |
| **Cross-College Access Attempt** | `404 STUDENT_NOT_FOUND` | Admin of College A attempts to view, verify, or approve student of College B | `documentVerification.controller.js:39`, `studentApproval.controller.js:29` | Rejects with 404; query is strictly scoped by `req.college_id` via middleware. |
| **Pending Student Portal Login** | `403 ACCOUNT_PENDING_APPROVAL` | Student attempts to log in to `/login` before approval | `auth.controller.js:279` | Blocks login; informs student to wait for approval confirmation email. |

---

## 8. Test Execution Results

All **39 automated integration tests across 4 test suites** were executed and passed with **100% success (39/39 Passed)**:

### Suite 1: Admission Workflow Manager Audit (`tests/admission/admission-workflow-manager-audit.test.js`)
*12 Scenarios — 100% Passed*

| # | Test Scenario | Expected Code / Behavior | Status | Verified Evidence |
| :---: | :--- | :--- | :---: | :--- |
| **1** | Setup-complete fails when prerequisite missing | `400 SETUP_INCOMPLETE` | **PASS** | Blocked with missing items list when courses/departments/fees missing. |
| **2** | Duplicate email registration rejected | `409 DUPLICATE_EMAIL` | **PASS** | Second registration with same email rejected with `DUPLICATE_EMAIL`. |
| **3** | Approve without verified documents fails | `400 DOCUMENTS_NOT_VERIFIED` | **PASS** | Mandatory document unverified; approve API returned 400. |
| **4** | Approve without fee structure fails | `404 FEE_STRUCTURE_NOT_FOUND` | **PASS** | Course had no fee structure; approve API rejected with 404 prompt. |
| **5** | Approve when course full fails | `409 CAPACITY_REACHED` | **PASS** | Course capacity reached; second student approval rejected with 409. |
| **6** | Confirm enrollment without division fails | `400 DIVISION_NOT_ASSIGNED` | **PASS** | Approved student with `division: null` rejected at confirm enrollment. |
| **7** | Tenant isolation blocks cross-college access | `404 STUDENT_NOT_FOUND` | **PASS** | College A admin cannot view or approve College B student. |
| **8** | Full Happy Path end-to-end | Complete lifecycle | **PASS** | Registration $\rightarrow$ Verification $\rightarrow$ Approval $\rightarrow$ Division Assign $\rightarrow$ Enrollment $\rightarrow$ Parent user created. |
| **9** | Block registration before setup completed | `400 COLLEGE_SETUP_INCOMPLETE` | **PASS** | Registration attempt on college with `setupCompleted: false` blocked (Issue #589). |
| **10** | Missing parent email warning feedback | Warning in response payload | **PASS** | Warning returned: `"Parent email was not provided; parent accounts skipped"` (Issue #591). |
| **11** | Fee structure lookup matches admission year | Correct year amount assigned | **PASS** | 2026 student matched 2026-2027 fee (₹75,000) instead of older fee (₹40,000) (Issue #588). |
| **12** | Registration accepts EWS category | Category persisted as EWS | **PASS** | Student registered with category `EWS` persisted successfully (Issue #590). |

### Suite 2: HOD Timetable & Division Workflow (`tests/admission/hod-division-workflow.test.js`)
*8 Scenarios — 100% Passed*
- HOD creates timetable defining divisions 'A' and 'B' scoped to their department: **PASS**
- Cross-department access restriction blocks HOD from creating timetables for other departments: **PASS**
- Division extraction API returns valid list of divisions for course: **PASS**
- Single division assignment validates against timetable divisions: **PASS**
- Bulk division assignment assigns divisions to multiple approved students: **PASS**
- Division validation rejects non-existent division (e.g. 'Z'): **PASS**
- Confirm enrollment succeeds once division is assigned: **PASS**
- Role isolation prevents HOD from calling student approval routes: **PASS**

### Additional Verified Suites:
- `tests/student/approve-student.test.js`: **3/3 Passed**
- `tests/document/document-verification.test.js`: **16/16 Passed**

---

## 9. Issues and Gaps Status

### Resolved Gaps (Fixed and Tested):

1. **[RESOLVED] Document Rejection ReferenceError (FIXED)**
   - *File*: `backend/src/controllers/documentVerification.controller.js:159`
   - *Details*: Properly destructured `{ student, document }` in `rejectStudentDocument`, preventing 500 crash during document rejection.
2. **[RESOLVED] Missing `FRONTEND_URL` in `.env.test` (FIXED)**
   - *File*: `backend/.env.test`
   - *Details*: Added `FRONTEND_URL` and `CLIENT_URL` to prevent URL construction crashes during email generation.
3. **[RESOLVED] Fee Structure Query Ignores `academicYear` (Issue #588 - FIXED)**
   - *File*: `backend/src/controllers/studentApproval.controller.js:148-185`
   - *Details*: Implemented priority matching: student `admissionYear` first (`YYYY-YYYY`), then `currentAcademicYear`, then fallback.
4. **[RESOLVED] Student Registration Allowed Before Setup Complete (Issue #589 - FIXED)**
   - *Files*: `backend/src/controllers/student.controller.js:304-311`, `frontend/src/pages/auth/StudentRegister.jsx`
   - *Details*: Backend rejects registration with `400 COLLEGE_SETUP_INCOMPLETE` if `college.setupCompleted !== true`.
5. **[RESOLVED] Category Enum Discrepancy: `OTHER` vs `EWS` (Issue #590 - FIXED)**
   - *Files*: `backend/src/utils/constants.js:75`, `backend/src/middlewares/validators/student.validator.js:160`, `frontend/src/pages/auth/StudentRegister.jsx`
   - *Details*: Added `EWS` to constants, validator, and registration form dropdown.
6. **[RESOLVED] Parent Account Creation Silent Skipping (Issue #591 - FIXED)**
   - *Files*: `backend/src/services/parentCreation.service.js:270`, `backend/src/controllers/studentApproval.controller.js:872`, `frontend/src/pages/dashboard/College-Admin/ApproveStudents.jsx`
   - *Details*: Warning returned in API response and displayed as UI toast when parent emails are omitted.

### Open Known Issues:

7. **[OPEN] Single-Student Division Assignment Modal Parsing Error (GitHub Issue #592)**
   - *File*: `frontend/src/pages/dashboard/College-Admin/ApproveStudents.jsx:349`
   - *Details*: When opening the division modal for a single student, the dropdown shows `"No valid divisions available for this student"` because the code expects an array directly on `res.data` instead of `res.data.data.divisions`.
   - *Operational Workaround*: **Use Bulk Division Assignment** (`POST /api/students/bulk-assign-division`), which functions properly.
   - *Fix Ready*: Update line 349 to: `const divisions = res.data?.data?.divisions || (Array.isArray(res.data) ? res.data : []);`.

---

## 10. Strategic Agenda for Meeting with Srijan

When reviewing the system architecture with Srijan, focus on these forward-looking architectural decisions:

1. **Standalone Division Master vs Timetable Dependency**:
   > *"Currently, classroom divisions ('A', 'B') are defined dynamically when an HOD creates a class timetable. Should we introduce a dedicated 'Division Master' collection so College Admins can pre-configure divisions with seat caps without waiting for HOD timetables?"*

2. **Division-Level Seat Capacity Limits**:
   > *"Course capacity is strictly enforced at approval time (`Course.maxStudents`). However, individual divisions have no seat quotas. Should we introduce division-level maximum limits (e.g. max 60 students per section)?"*

3. **Principal Admission Dashboard Role**:
   > *"The backend allows the `PRINCIPAL` role to perform bulk division assignments and view registered students, but the frontend currently lacks a dedicated admission dashboard view for Principals. Should we expose this view to Principals?"*

4. **Dynamic Admission Form Builder Scope**:
   > *"The current registration form combines standard personal/academic inputs with dynamic document requirements (`DocumentConfig`). Should Phase 2 introduce a fully customizable drag-and-drop form builder for college-specific application fields?"*

5. **Sign-off on Issue #592 Patch**:
   > *"Review and approve the one-line frontend patch for `ApproveStudents.jsx` to resolve the single-student division dropdown modal."*