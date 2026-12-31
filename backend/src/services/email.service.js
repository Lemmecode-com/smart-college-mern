const nodemailer = require("nodemailer");
const logger = require("../utils/logger");
const { getCollegeTransporter, getGlobalTransporter } = require("./collegeEmail.service");

exports.sendRegistrationPaymentResumeLink = async ({
  to,
  studentName,
  collegeName,
  collegeId,
  resumeUrl,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);
  const escapeHtml = (value) =>
    String(value || "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);

  await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `Complete your registration payment - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2>Complete your registration payment</h2>
        <p>Dear ${escapeHtml(studentName)},</p>
        <p>Your application to ${escapeHtml(collegeName)} is saved and waiting for payment.</p>
        <p><a href="${escapeHtml(resumeUrl)}">Continue to payment</a></p>
        <p>This link expires in 45 minutes. If you did not request it, you can ignore this email.</p>
      </div>
    `,
  });
};

exports.sendPaymentReminderEmail = async ({ to, studentName, installment, collegeId }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: "Fee Payment Reminder",
    html: `
      <p>Dear ${studentName},</p>
      <p>This is a reminder that your fee installment <b>${installment.name}</b>
      of amount <b>₹${installment.amount}</b> is due on
      <b>${installment.dueDate.toDateString()}</b>.</p>
      <p>Please log in to the portal and complete the payment.</p>
      <br/>
      <p>Regards,<br/>${fromName}</p>
    `,
  };

  await transporter.sendMail(mailOptions);
};

/**
 * Send Payment Receipt Email after successful payment
 */
exports.sendPaymentReceiptEmail = async ({
  to,
  studentName,
  installment,
  totalFee,
  paidAmount,
  remainingAmount,
  collegeId,
  collegeGstin = null,
  attachments = [],
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  if (!collegeGstin && collegeId) {
    try {
      const College = require("../models/college.model");
      const collegeDoc = await College.findById(collegeId).select("gstin");
      if (collegeDoc?.gstin) {
        collegeGstin = collegeDoc.gstin;
      }
    } catch (_) {}
  }

  const effectiveTax = installment.taxBreakdown || installment.taxDetails;
  const isTaxApplicable = Boolean(effectiveTax && effectiveTax.isTaxApplicable);
  const hasValidGstin = Boolean(collegeGstin && typeof collegeGstin === "string" && collegeGstin.trim().length === 15);

  let taxRows = "";
  let complianceRows = "";
  if (isTaxApplicable) {
    if (collegeGstin) {
      complianceRows += `
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>College GSTIN:</b></td>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${collegeGstin}</td>
        </tr>
      `;
    }
    const sacCode = effectiveTax.sacCode || "999299";
    complianceRows += `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>SAC Code:</b></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${sacCode}</td>
      </tr>
    `;
    const placeOfSupply = effectiveTax.placeOfSupply || "Maharashtra (27)";
    complianceRows += `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Place of Supply:</b></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${placeOfSupply}</td>
      </tr>
    `;

    const base = effectiveTax.baseAmount !== undefined
      ? effectiveTax.baseAmount
      : effectiveTax.taxableBase !== undefined
      ? effectiveTax.taxableBase
      : (installment.amount - effectiveTax.totalTax);
    const taxSplit = effectiveTax.taxSplit || {};

    taxRows += `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Base Fee:</b></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">₹${base.toLocaleString("en-IN")}</td>
      </tr>
    `;

    let isUniform = taxSplit.isUniformRate;
    if (isUniform === undefined) {
      if (Array.isArray(effectiveTax.lineItems) && effectiveTax.lineItems.length > 0) {
        const taxable = effectiveTax.lineItems.filter(l => Number(l.gstRate) > 0 || Number(l.gstAmount) > 0);
        const unique = [...new Set(taxable.map(l => Number(l.gstRate)))];
        isUniform = unique.length === 1;
      } else if (taxSplit.cgstRate != null || taxSplit.igstRate != null) {
        isUniform = true;
      } else {
        isUniform = false;
      }
    }

    if (taxSplit.type === "INTER_STATE" || taxSplit.igstAmount > 0) {
      const hasUniform = Boolean(isUniform && taxSplit.igstRate);
      const igstLabel = hasUniform ? `IGST (${taxSplit.igstRate}%):` : "IGST:";
      taxRows += `
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>${igstLabel}</b></td>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">₹${(taxSplit.igstAmount || effectiveTax.totalTax).toLocaleString("en-IN")}</td>
        </tr>
      `;
    } else {
      const hasUniform = Boolean(isUniform && taxSplit.cgstRate);
      const cgstLabel = hasUniform ? `CGST (${taxSplit.cgstRate}%):` : "CGST:";
      const sgstLabel = hasUniform ? `SGST (${taxSplit.sgstRate}%):` : "SGST:";
      taxRows += `
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>${cgstLabel}</b></td>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">₹${(taxSplit.cgstAmount || (effectiveTax.totalTax / 2)).toLocaleString("en-IN")}</td>
        </tr>
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>${sgstLabel}</b></td>
          <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">₹${(taxSplit.sgstAmount || (effectiveTax.totalTax / 2)).toLocaleString("en-IN")}</td>
        </tr>
      `;
    }

    const totalTaxVal = effectiveTax.totalTax !== undefined
      ? effectiveTax.totalTax
      : ((taxSplit.cgstAmount || 0) + (taxSplit.sgstAmount || 0) + (taxSplit.igstAmount || 0));
    taxRows += `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Total GST:</b></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">₹${totalTaxVal.toLocaleString("en-IN")}</td>
      </tr>
    `;
  }

  let lineItemsHtml = "";
  if (isTaxApplicable && Array.isArray(effectiveTax.lineItems) && effectiveTax.lineItems.length > 0) {
    const isInterState = effectiveTax.taxSplit?.type === "INTER_STATE" || effectiveTax.taxSplit?.igstAmount > 0;
    lineItemsHtml = `
      <div style="margin: 20px 0;">
        <h4 style="margin: 0 0 10px 0; color: #1e293b; font-size: 14px; text-transform: uppercase;">Fee Component & GST Breakdown</h4>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="background: #e2e8f0; color: #1e293b;">
              <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: left;">Component</th>
              <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">Base Amount</th>
              <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">GST Rate</th>
              ${isInterState ? `
                <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">IGST</th>
              ` : `
                <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">CGST</th>
                <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">SGST</th>
              `}
              <th style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">Total Amount</th>
            </tr>
          </thead>
          <tbody>
            ${effectiveTax.lineItems.map(item => {
              if (isInterState) {
                const iRate = item.igstRate !== undefined ? item.igstRate : item.gstRate;
                const iAmt = item.igstAmount !== undefined ? item.igstAmount : item.gstAmount;
                return `
                  <tr>
                    <td style="padding: 8px; border: 1px solid #cbd5e1;">${item.name}</td>
                    <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(item.baseAmount) || 0).toLocaleString("en-IN")}</td>
                    <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">${item.gstRate}%</td>
                    <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(iAmt) || 0).toLocaleString("en-IN")} <span style="font-size:11px;color:#64748b;">(${iRate}%)</span></td>
                    <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(item.totalAmount) || 0).toLocaleString("en-IN")}</td>
                  </tr>
                `;
              }
              const cRate = item.cgstRate !== undefined ? item.cgstRate : (item.gstRate / 2);
              const cAmt = item.cgstAmount !== undefined ? item.cgstAmount : (item.gstAmount / 2);
              const sRate = item.sgstRate !== undefined ? item.sgstRate : (item.gstRate / 2);
              const sAmt = item.sgstAmount !== undefined ? item.sgstAmount : (item.gstAmount / 2);
              return `
                <tr>
                  <td style="padding: 8px; border: 1px solid #cbd5e1;">${item.name}</td>
                  <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(item.baseAmount) || 0).toLocaleString("en-IN")}</td>
                  <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">${item.gstRate}%</td>
                  <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(cAmt) || 0).toLocaleString("en-IN")} <span style="font-size:11px;color:#64748b;">(${cRate}%)</span></td>
                  <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(sAmt) || 0).toLocaleString("en-IN")} <span style="font-size:11px;color:#64748b;">(${sRate}%)</span></td>
                  <td style="padding: 8px; border: 1px solid #cbd5e1; text-align: right;">₹${(Number(item.totalAmount) || 0).toLocaleString("en-IN")}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: (isTaxApplicable && hasValidGstin)
      ? "Payment Receipt / Tax Invoice - College Fee"
      : "Payment Receipt - College Fee",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #28a745;">✅ Payment Successful!</h2>
        
        <p>Dear <b>${studentName}</b>,</p>
        <p>Your fee payment has been successfully processed.</p>
        
        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="margin-top: 0;">Payment Details</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Installment:</b></td>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${installment.name}</td>
            </tr>
            ${complianceRows}
            ${taxRows}
            <tr>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Amount Paid:</b></td>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">₹${installment.amount.toLocaleString("en-IN")}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Payment Date:</b></td>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${new Date(installment.paidAt).toLocaleDateString("en-IN")}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6;"><b>Transaction ID:</b></td>
              <td style="padding: 8px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${installment.transactionId}</td>
            </tr>
          </table>
          ${lineItemsHtml}
        </div>
        
        <div style="background: #e7f3ff; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <h4 style="margin-top: 0;">Fee Summary</h4>
          <table style="width: 100%;">
            <tr>
              <td>Total Fee:</td>
              <td style="text-align: right;"><b>₹${totalFee.toLocaleString("en-IN")}</b></td>
            </tr>
            <tr>
              <td>Paid Amount:</td>
              <td style="text-align: right; color: #28a745;"><b>₹${paidAmount.toLocaleString("en-IN")}</b></td>
            </tr>
            <tr>
              <td>Remaining Amount:</td>
              <td style="text-align: right; color: #dc3545;"><b>₹${remainingAmount.toLocaleString("en-IN")}</b></td>
            </tr>
          </table>
        </div>
        
        <p style="color: #6c757d; font-size: 14px;">
          This is an automatically generated receipt. Please save this email for your records.
        </p>
        
        <br/>
        <p>Regards,<br/><b>${fromName}</b></p>
      </div>
    `,
    attachments: Array.isArray(attachments) ? attachments : [],
  };

  await transporter.sendMail(mailOptions);
};

/**
 * Send Student Registration Success Email
 */
exports.sendRegistrationSuccessEmail = async ({
  to,
  studentName,
  collegeName,
  courseName,
  admissionYear,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `📝 Registration Successful - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #17a2b8;">📝 Registration Successful!</h2>

        <p>Dear <b>${studentName}</b>,</p>
        <p>Thank you for registering with <b>${collegeName}</b>.</p>
        <p>Your registration has been successfully submitted and is currently <b style="color: #ffc107;">pending approval</b> by the admission office.</p>

        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="margin-top: 0; color: #1a4b6d;">Registration Details</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>College:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${collegeName}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Course:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${courseName || "To be allocated"}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Academic Year:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${admissionYear}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Status:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;"><span style="color: #ffc107; font-weight: bold;">⏳ Pending Approval</span></td>
            </tr>
          </table>
        </div>

        <div style="background: #e7f3ff; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <h4 style="margin-top: 0; color: #1a4b6d;">📋 What Happens Next?</h4>
          <ul style="margin: 10px 0; padding-left: 20px; color: #495057;">
            <li>The admission office will review your application</li>
            <li>You will receive an email once your application is approved</li>
            <li>After approval, you can log in to the student portal</li>
            <li>Complete the fee payment process to confirm your admission</li>
          </ul>
        </div>

        <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <h4 style="margin-top: 0; color: #856404;">⏱️ Expected Timeline</h4>
          <p style="color: #856404; margin-bottom: 0;">
            Your application will be reviewed within <b>3-5 working days</b>. 
            Please keep checking your email for updates.
          </p>
        </div>

        <p style="color: #6c757d; font-size: 14px;">
          If you have any questions, please contact the admission office.
        </p>

        <hr style="border: none; border-top: 1px solid #dee2e6; margin: 20px 0;"/>
        <p style="color: #6c757d; font-size: 12px; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Registration success email sent", {
      recipient: to.split("@")[0] + "@***",
    });
  } catch (error) {
    logger.logError("❌ Failed to send registration email", {
      error: error.message,
    });
  }
};

/**
 * Send Admission Approval Email with Login Credentials
 */
exports.sendAdmissionApprovalEmail = async ({
  to,
  studentName,
  courseName,
  collegeName,
  admissionYear,
  enrollmentNumber,
  loginUrl,
  email,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `🎉 Admission Approved - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #1f6f8b 0%, #134952 100%); padding: 30px; text-align: center; border-radius: 12px 12px 0 0;">
          <h1 style="color: white; margin: 0; font-size: 28px;">🎉 Congratulations!</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 10px 0 0 0; font-size: 16px;">Your Admission Has Been Approved</p>
        </div>

        <!-- Body -->
        <div style="padding: 30px; background: #ffffff; border: 1px solid #e0e0e0;">
          <p style="font-size: 16px; color: #333;">Dear <strong>${studentName}</strong>,</p>
          
          <p style="font-size: 15px; color: #555; line-height: 1.6;">
            We are pleased to inform you that your admission has been <strong style="color: #1f6f8b;">approved</strong> 
            for the academic year <strong>${admissionYear}</strong>.
          </p>

          <!-- Admission Details -->
          <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <h3 style="margin-top: 0; color: #1f6f8b; font-size: 18px;">📋 Admission Details</h3>
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><strong>College:</strong></td>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${collegeName}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><strong>Course:</strong></td>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${courseName}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><strong>Enrollment Number:</strong></td>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${enrollmentNumber || "Will be assigned shortly"}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0;"><strong>Academic Year:</strong></td>
                <td style="padding: 10px 0; text-align: right;">${admissionYear}</td>
              </tr>
            </table>
          </div>

          <!-- Login Credentials -->
          <div style="background: linear-gradient(135deg, #e8f5e9 0%, #c8e6c9 100%); padding: 25px; border-radius: 8px; margin: 25px 0; border: 2px solid #4caf50;">
            <h3 style="margin-top: 0; color: #2e7d32; font-size: 18px;">🔐 Your Login Credentials</h3>

            <p style="color: #555; font-size: 14px; margin-bottom: 15px;">
              You can now access your student portal to view your progress, attendance, and reports.
            </p>

            <div style="text-align: center; margin: 25px 0;">
              <a href="${loginUrl}"
                 style="background: linear-gradient(135deg, #1f6f8b 0%, #134952 100%); 
                        color: white; 
                        padding: 15px 40px; 
                        text-decoration: none; 
                        border-radius: 8px; 
                        font-weight: 600; 
                        font-size: 16px;
                        display: inline-block;
                        box-shadow: 0 4px 15px rgba(31, 111, 139, 0.3);">
                🚀 Login to Student Portal
              </a>
            </div>

            <p style="color: #666; font-size: 14px; margin: 15px 0 0 0; text-align: center;">
              Login using your registered email: <br/>
              <strong style="color: #1f6f8b; font-size: 16px;">${email || to}</strong>
            </p>

            <p style="color: #999; font-size: 13px; margin: 10px 0 0 0; text-align: center; font-style: italic;">
              Use the password you created during registration
            </p>
          </div>

          <!-- Next Steps -->
          <div style="background: #e3f2fd; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <h4 style="margin-top: 0; color: #1565c0; font-size: 16px;">📌 Next Steps</h4>
            <ol style="margin: 10px 0; padding-left: 20px; color: #555; line-height: 1.8;">
              <li>Login to your student portal using your credentials</li>
              <li>Complete your profile information</li>
              <li>View your fee structure and make payments</li>
              <li>Download your admission letter from documents section</li>
              <li>Check your course timetable and subject allocation</li>
            </ol>
          </div>

          <!-- Support -->
          <div style="background: #fff3e0; padding: 15px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #ff9800;">
            <p style="margin: 0; color: #e65100; font-size: 14px;">
              <strong>💡 Need Help?</strong> If you face any issues, contact the admission office at 
              <a href="mailto:${process.env.SUPPORT_EMAIL || "support@college.edu"}" style="color: #e65100;">
                ${process.env.SUPPORT_EMAIL || "support@college.edu"}
              </a>
            </p>
          </div>

          <p style="color: #666; font-size: 14px; margin-top: 25px;">
            Welcome to our college community! We look forward to seeing you thrive academically.
          </p>

          <p style="color: #333; margin-top: 30px;">
            Regards,<br/>
            <strong>Admissions Team</strong><br/>
            ${collegeName}
          </p>
        </div>

        <!-- Footer -->
        <div style="background: #f5f5f5; padding: 20px; text-align: center; border-radius: 0 0 12px 12px; border: 1px solid #e0e0e0; border-top: none;">
          <p style="color: #999; font-size: 12px; margin: 0;">
            This is an automated message. Please do not reply to this email.<br/>
            © ${new Date().getFullYear()} ${collegeName}. All rights reserved.
          </p>
        </div>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Admission approval email sent", {
      recipient: to.split("@")[0] + "@***",
    });
    return true;
  } catch (error) {
    logger.logError("❌ Failed to send admission approval email", {
      error: error.message,
    });
    throw error;
  }
};

/**
 * Send Admission Offer Email
 * Sent when student status changes to OFFER_MADE
 */
exports.sendAdmissionOfferEmail = async ({
  to,
  studentName,
  courseName,
  collegeName,
  admissionYear,
  enrollmentNumber,
  loginUrl,
  email,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `🎫 Admission Offer - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: linear-gradient(135deg, #1f6f8b 0%, #134952 100%); padding: 30px; text-align: center; border-radius: 12px 12px 0 0;">
          <h1 style="color: white; margin: 0; font-size: 28px;">🎫 Admission Offer</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 10px 0 0 0; font-size: 16px;">Your seat is reserved</p>
        </div>

        <div style="padding: 30px; background: #ffffff; border: 1px solid #e0e0e0;">
          <p style="font-size: 16px; color: #333;">Dear <strong>${studentName}</strong>,</p>
          
          <p style="font-size: 15px; color: #555; line-height: 1.6;">
            We are pleased to offer you admission to <strong>${courseName}</strong> for the academic year <strong>${admissionYear}</strong>.
          </p>

          <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <h3 style="margin-top: 0; color: #1f6f8b; font-size: 18px;">📋 Offer Details</h3>
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><strong>College:</strong></td>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${collegeName}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><strong>Course:</strong></td>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${courseName}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><strong>Enrollment Number:</strong></td>
                <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;"><strong>${enrollmentNumber}</strong></td>
              </tr>
              <tr>
                <td style="padding: 10px 0;"><strong>Status:</strong></td>
                <td style="padding: 10px 0; text-align: right;"><span style="color: #ffc107; font-weight: bold;">OFFER MADE</span></td>
              </tr>
            </table>
          </div>

          <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
            <h4 style="margin-top: 0; color: #856404;">⚠️ Next Steps</h4>
            <ol style="margin: 10px 0; padding-left: 20px; color: #495057;">
              <li>Log in to the student portal using your credentials</li>
              <li>Review and confirm your enrollment</li>
              <li>Complete fee payment to finalize admission</li>
              <li>Complete your profile and upload any pending documents</li>
            </ol>
          </div>

          <div style="text-align: center; margin: 25px 0;">
            <a href="${loginUrl}"
               style="background: linear-gradient(135deg, #1f6f8b 0%, #134952 100%); 
                      color: white; 
                      padding: 15px 40px; 
                      text-decoration: none; 
                      border-radius: 8px; 
                      font-weight: 600; 
                      font-size: 16px;
                      display: inline-block;">
              🚀 Login to Student Portal
            </a>
          </div>

          <p style="color: #666; font-size: 14px;">
            Please complete your enrollment within 7 days by logging in and confirming your acceptance.
          </p>

          <p style="color: #333; margin-top: 30px;">
            Regards,<br/>
            <strong>Admissions Team</strong><br/>
            ${collegeName}
          </p>
        </div>

        <div style="background: #f5f5f5; padding: 20px; text-align: center; border-radius: 0 0 12px 12px; border: 1px solid #e0e0e0; border-top: none;">
          <p style="color: #999; font-size: 12px; margin: 0;">
            This is an automated message. Please do not reply to this email.<br/>
            © ${new Date().getFullYear()} ${collegeName}. All rights reserved.
          </p>
        </div>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Admission offer email sent", {
      recipient: to.split("@")[0] + "@***",
    });
    return true;
  } catch (error) {
    logger.logError("❌ Failed to send admission offer email", {
      error: error.message,
    });
    throw error;
  }
};

/**
 * Send Admission Rejection Email
 */
exports.sendAdmissionRejectionEmail = async ({
  to,
  studentName,
  collegeName,
  reason,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  logger.logInfo("📧 [EMAIL SERVICE] sendAdmissionRejectionEmail called", {
    recipient: to.split("@")[0] + "@***",
  });
  logger.logInfo("📧 [EMAIL SERVICE] Email config", {
    EMAIL_USER: process.env.EMAIL_USER ? "SET" : "NOT SET",
    EMAIL_PASS: process.env.EMAIL_PASS ? "SET" : "NOT SET",
    studentName,
    collegeName,
  });

  const mailOptions = {
    from: process.env.EMAIL_USER,
    to,
    subject: `Admission Application Status - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #6c757d;">Admission Application Update</h2>

        <p>Dear <b>${studentName}</b>,</p>
        <p>Thank you for applying to ${collegeName}.</p>
        <p>After careful review, we regret to inform you that your admission application has been <b style="color: #dc3545;">not approved</b> at this time.</p>

        ${
          reason
            ? `
        <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <h4 style="margin-top: 0; color: #856404;">Reason for Rejection</h4>
          <p style="color: #856404; margin-bottom: 0;">${reason}</p>
        </div>
        `
            : ""
        }

        <div style="background: #e7f3ff; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <h4 style="margin-top: 0; color: #1a4b6d;">📝 What's Next?</h4>
          <ul style="margin: 10px 0; padding-left: 20px; color: #495057;">
            <li>You can reapply with corrected/updated information if applicable</li>
            <li>Contact the admission office for clarification</li>
            <li>Check if you meet all eligibility criteria for your chosen course</li>
          </ul>
        </div>

        <p style="color: #6c757d; font-size: 14px;">If you have any questions, please contact our admission office.</p>

        <hr style="border: none; border-top: 1px solid #dee2e6; margin: 20px 0;"/>
        <p style="color: #6c757d; font-size: 12px; text-align: center;">This is an automated message. Please do not reply.</p>
      </div>
    `,
  };

  try {
    logger.logInfo("📧 [EMAIL SERVICE] Sending email via transporter...");
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("📧 [EMAIL SERVICE] Email sent successfully", {
      messageId: info.messageId,
    });
    logger.logInfo("✅ Admission rejection email sent", {
      recipient: to.split("@")[0] + "@***",
    });
  } catch (error) {
    logger.logError("❌ [EMAIL SERVICE] Failed to send email", {
      error: error.message,
    });
    logger.logError("❌ [EMAIL SERVICE] Error stack", { error: error.stack });
    throw error; // Re-throw so the caller knows it failed
  }
};

/**
 * Send Low Attendance Alert Email to Student
 */
exports.sendLowAttendanceAlertEmail = async ({
  to,
  studentName,
  attendancePercentage,
  courseName,
  collegeName,
  minimumRequired = 75,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `⚠️ Low Attendance Alert - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #dc3545;">⚠️ Low Attendance Alert</h2>

        <p>Dear <b>${studentName}</b>,</p>
        <p>This is to inform you that your current attendance is <b style="color: #dc3545;">below the minimum required threshold</b>.</p>

        <div style="background: #fff3cd; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <h3 style="margin-top: 0; color: #856404;">Attendance Summary</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Course:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${courseName}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Current Attendance:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right; color: #dc3545; font-weight: bold;">${attendancePercentage}%</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Minimum Required:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${minimumRequired}%</td>
            </tr>
            <tr>
              <td style="padding: 10px 0;"><b>Deficit:</b></td>
              <td style="padding: 10px 0; text-align: right; color: #dc3545; font-weight: bold;">${minimumRequired - attendancePercentage}%</td>
            </tr>
          </table>
        </div>

        <div style="background: #f8d7da; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc3545;">
          <h4 style="margin-top: 0; color: #721c24;">⚠️ Important Notice</h4>
          <p style="margin: 10px 0; color: #721c24;">
            Students with attendance below ${minimumRequired}% may not be eligible to appear for examinations.
          </p>
        </div>

        <div style="background: #d4edda; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #28a745;">
          <h4 style="margin-top: 0; color: #155724;">💡 Recommendations</h4>
          <ul style="margin: 10px 0; padding-left: 20px; color: #155724;">
            <li>Attend all upcoming classes regularly</li>
            <li>Meet with your course coordinator for guidance</li>
            <li>Submit medical certificates if absence was due to illness</li>
            <li>Request condonation if eligible (subject to college policies)</li>
          </ul>
        </div>

        <p style="color: #6c757d; font-size: 14px;">
          Please take this matter seriously and improve your attendance to avoid academic penalties.
        </p>

        <br/>
        <p>Regards,<br/><b>Academic Office</b><br/>${collegeName}</p>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Low attendance alert sent", {
      recipient: to.split("@")[0] + "@***",
    });
  } catch (error) {
    logger.logError("❌ Failed to send low attendance alert", {
      error: error.message,
    });
  }
};

/**
 * Send Low Attendance Alert Email to Parents
 */
exports.sendLowAttendanceAlertToParents = async ({
  to,
  parentName,
  studentName,
  attendancePercentage,
  courseName,
  collegeName,
  minimumRequired = 75,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `⚠️ Low Attendance Alert - ${studentName} - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #dc3545;">⚠️ Low Attendance Alert</h2>

        <p>Dear <b>${parentName || "Parent/Guardian"}</b>,</p>
        <p>This is to bring to your kind attention that your ward's attendance is currently <b style="color: #dc3545;">below the minimum required threshold</b> at ${collegeName}.</p>

        <div style="background: #fff3cd; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <h3 style="margin-top: 0; color: #856404;">Student Attendance Details</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Student Name:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${studentName}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Course:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${courseName}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Current Attendance:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right; color: #dc3545; font-weight: bold;">${attendancePercentage}%</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6;"><b>Minimum Required:</b></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #dee2e6; text-align: right;">${minimumRequired}%</td>
            </tr>
          </table>
        </div>

        <div style="background: #f8d7da; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc3545;">
          <h4 style="margin-top: 0; color: #721c24;">⚠️ Academic Impact</h4>
          <p style="margin: 10px 0; color: #721c24;">
            As per college regulations, students with attendance below ${minimumRequired}% may not be permitted to appear for semester examinations.
          </p>
        </div>

        <div style="background: #e7f3ff; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <h4 style="margin-top: 0; color: #1a4b6d;">📞 Action Required</h4>
          <p style="margin: 10px 0; color: #495057;">
            We request you to discuss this matter with your ward and ensure regular class attendance henceforth. 
            For any queries or clarifications, please contact the academic office.
          </p>
        </div>

        <br/>
        <p>Regards,<br/><b>Academic Office</b><br/>${collegeName}</p>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Low attendance alert sent to parent", {
      recipient: to.split("@")[0] + "@***",
    });
  } catch (error) {
    logger.logError("❌ Failed to send low attendance alert to parent", {
      error: error.message,
    });
  }
};

/**
 * Send OTP Email for Password Reset
 */
exports.sendOTPEmail = async ({ to, otp, userType, expiresIn, collegeId }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }
  
  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `Password Reset OTP - College ERP`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #1a4b6d;">🔐 Password Reset Request</h2>

        <p>Hello,</p>
        <p>We received a request to reset your password for your <b>${userType}</b> account.</p>

        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center;">
          <p style="margin: 0 0 10px 0; color: #6c757d;">Your One-Time Password (OTP) is:</p>
          <h1 style="color: #1a4b6d; margin: 10px 0; font-size: 2.5rem; letter-spacing: 5px;">
            ${otp}
          </h1>
          <p style="color: #dc3545; font-weight: 600;">
            ⏰ Valid for ${expiresIn} minutes only
          </p>
        </div>

        <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <p style="margin: 0; font-size: 14px;">
            <strong>⚠️ Important:</strong>
            <ul style="margin: 10px 0; padding-left: 20px;">
              <li>Do not share this OTP with anyone</li>
              <li>This OTP is valid for ${expiresIn} minutes only</li>
              <li>If you didn't request this, please ignore this email</li>
            </ul>
          </p>
        </div>

        <p style="color: #6c757d; font-size: 14px;">
          For security reasons, never share your password or OTP with anyone, including College ERP staff.
        </p>

        <br/>
        <p>Regards,<br/><b>College ERP Team</b></p>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
};

/**
 * Send Email to College Admin from Super Admin
 */
exports.sendEmailToCollegeAdmin = async ({
  to,
  collegeName,
  subject,
  message,
  collegeId,
}) => {
  const { transporter, fromEmail } = await getGlobalTransporter();

  const mailOptions = {
    from: `"NOVAA" <${fromEmail}>`,
    to,
    subject: subject || `Welcome to NOVAA`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
        <h2 style="color: #1a4b6d; text-align: center;">Welcome to NOVAA</h2>
        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #1a4b6d;">
          <p style="margin: 0; color: #333; white-space: pre-wrap; font-size: 15px; line-height: 1.6;">${message}</p>
        </div>
        <p style="color: #6c757d; font-size: 12px; text-align: center; margin-top: 20px;">Best Regards,<br/><strong>NOVAA (SUPERADMIN)</strong></p>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("Email sent to college admin", {
      recipient: to.split("@")[0] + "@***",
      messageId: info.messageId,
    });
    return true;
  } catch (error) {
    logger.logError("Failed to send email to college admin", {
      error: error.message,
    });
    throw error;
  }
};


/**
 * Send Account Status Change Email (Deactivation/Reactivation Notification)
 */
exports.sendAccountStatusEmail = async ({
  to,
  studentName,
  collegeName,
  status,
  reason,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const isDeactivated = status === "DEACTIVATED";
  const statusText = isDeactivated ? "Deactivated" : "Reactivated";
  const statusColor = isDeactivated ? "#dc3545" : "#28a745";

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `Account ${statusText} - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: ${statusColor};">Account ${statusText}</h2>
        <p>Dear <b>${studentName}</b>,</p>
        <p>Your account has been <b style="color: ${statusColor};">${statusText}</b> at <b>${collegeName}</b>.</p>
        ${reason ? `<div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0;"><h4>Reason</h4><p>${reason}</p></div>` : ""}
        ${isDeactivated ? `<p>Contact the college administrator for reactivation.</p>` : `<p><b>Your account is now active!</b> You can log in to the student portal.</p>`}
        <p style="color: #6c757d; font-size: 12px;">This is an automated message.</p>
      </div>
    `,
  };

  logger.logInfo("📧 Attempting to send email", { to, from: mailOptions.from, host: transporter.options.host });

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Account status email sent", { recipient: to.split("@")[0] + "@***", status, messageId: info.messageId });
  } catch (error) {
    logger.logError("❌ Failed to send account status email", { error: error.message, code: error.code, errno: error.errno, syscall: error.syscall });
  }
};

/**
 * Send Staff/Teacher Credentials Email
 */
exports.sendStaffCredentialsEmail = async ({ to, name, temporaryPassword, collegeId }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: "Your Account Has Been Created - Action Required",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
        <h2 style="color: #1a4b6d; text-align: center;">Welcome to the College Management System</h2>

        <p>Dear ${name},</p>

        <p>Your account has been created by the college administration. You can now log in to the portal using the credentials below.</p>

        <div style="background: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
          <h3 style="margin-top: 0; color: #1a4b6d;">Your Account Details:</h3>
          <p><strong>Email:</strong> ${to}</p>
          <p><strong>Role:</strong> Staff/Teacher</p>
          <p><strong>Temporary Password:</strong> <code style="background: #e9ecef; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${temporaryPassword}</code></p>
        </div>

        <div style="background: #fff3cd; border: 1px solid #ffeaa7; padding: 15px; border-radius: 5px; margin: 20px 0;">
          <h4 style="margin-top: 0; color: #856404;">⚠️ Important: Change Your Password</h4>
          <p>For security reasons, you must change your temporary password on your first login.</p>
          <p>Please log in to the portal and update your password immediately.</p>
        </div>

        <h3>What you can do in the portal:</h3>
        <ul>
          <li>View and manage your profile information</li>
          <li>Mark and review attendance</li>
          <li>Access your timetable and schedule</li>
          <li>View attendance reports</li>
          <li>Receive important notifications and announcements</li>
        </ul>

        <p>If you have any questions or need assistance, please contact the college administration.</p>

        <hr style="border: none; border-top: 1px solid #ddd; margin: 30px 0;">
        <p style="text-align: center; color: #666; font-size: 14px;">
          This is an automated message from ${fromName}. Please do not reply to this email.
        </p>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Staff credentials email sent", { recipient: to.split("@")[0] + "@***", messageId: info.messageId });
    return { success: true };
  } catch (error) {
    logger.logError("❌ Failed to send staff credentials email", { error: error.message, code: error.code, errno: error.errno, syscall: error.syscall });
    return { success: false, error: error.message };
  }
};

/**
 * Send Parent Account Creation Email
 */
exports.sendParentAccountCreatedEmail = async ({
  to,
  parentName,
  studentName,
  loginUrl,
  tempPassword,
  collegeId,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: "Parent Portal Account Created - Action Required",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
        <h2 style="color: #286079; text-align: center;">Welcome to Parent Portal</h2>

        <p>Dear ${parentName},</p>

        <p>A parent account has been created for you in our College Management System to help you stay connected with your child's academic progress.</p>

        <div style="background: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
          <h3 style="margin-top: 0; color: #286079;">Your Account Details:</h3>
          <p><strong>Student:</strong> ${studentName}</p>
          <p><strong>Email:</strong> ${to}</p>
          <p><strong>Role:</strong> Parent/Guardian</p>
          <p><strong>Temporary Password:</strong> <code style="background: #e9ecef; padding: 2px 6px; border-radius: 3px; font-family: monospace;">${tempPassword}</code></p>
        </div>

        <div style="background: #fff3cd; border: 1px solid #ffeaa7; padding: 15px; border-radius: 5px; margin: 20px 0;">
          <h4 style="margin-top: 0; color: #856404;">⚠️ Important: Change Your Password</h4>
          <p>For security reasons, you must change your temporary password on first login.</p>
          <p><strong>Please click the link below to login and set a new password:</strong></p>
          <p style="text-align: center; margin: 20px 0;">
            <a href="${loginUrl}" style="background: #286079; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block;">Login to Parent Portal</a>
          </p>
        </div>

        <h3>What you can do in the Parent Portal:</h3>
        <ul>
          <li>View your child's academic profile and progress</li>
          <li>Monitor attendance records</li>
          <li>Check fee payment status and history</li>
          <li>Receive important notifications and announcements</li>
          <li>Stay updated with college events and activities</li>
        </ul>

        <p>If you have any questions or need assistance, please contact the college administration.</p>

        <hr style="border: none; border-top: 1px solid #ddd; margin: 30px 0;">
        <p style="text-align: center; color: #666; font-size: 14px;">
          This is an automated message from ${fromName}. Please do not reply to this email.
        </p>
      </div>
    `,
  };

  logger.logInfo("📧 Attempting to send parent account creation email", { to, from: mailOptions.from, host: transporter.options.host });

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Parent account creation email sent", { recipient: to.split("@")[0] + "@***", messageId: info.messageId });
    return { success: true };
  } catch (error) {
    logger.logError("❌ Failed to send parent account creation email", { error: error.message, code: error.code, errno: error.errno, syscall: error.syscall });
    return { success: false, error: error.message };
  }
};

/**
 * Send Email Changed Security Notification
 */
exports.sendEmailChangedNotification = async ({ to, userName, oldEmail, newEmail, collegeId }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: "Account Email Changed - Security Notification",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #1a4b6d;">Account Security Notification</h2>
        <p>Dear ${userName || "User"},</p>
        <p>The email address for your account has been successfully changed from <strong>${oldEmail}</strong> to <strong>${newEmail}</strong>.</p>
        <p>If you did not request this change, please contact your administrator immediately.</p>
        <p style="color: #6c757d; font-size: 12px;">This is an automated security notification. Please do not reply to this email.</p>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Email changed notification sent", { recipient: to.split("@")[0] + "@***", messageId: info.messageId });
    return { success: true };
  } catch (error) {
    logger.logError("❌ Failed to send email changed notification", { error: error.message, code: error.code, errno: error.errno, syscall: error.syscall });
    return { success: false, error: error.message };
  }
};

/**
 * Send OTP Email for College Official Email Change
 * Sent to the NEW college email address
 */
exports.sendCollegeEmailOTP = async ({ to, otp, collegeName, expiresIn, collegeId }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `College Official Email Change Verification`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #1a4b6d;">🔐 College Email Change Verification</h2>

        <p>Hello,</p>
        <p>A request has been made to change the official institutional email address for <b>${collegeName || "your institution"}</b>.</p>

        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center;">
          <p style="margin: 0 0 10px 0; color: #6c757d;">Your One-Time Password (OTP) is:</p>
          <h1 style="color: #1a4b6d; margin: 10px 0; font-size: 2.5rem; letter-spacing: 5px;">
            ${otp}
          </h1>
          <p style="color: #dc3545; font-weight: 600;">
            ⏰ Valid for ${expiresIn} minutes only
          </p>
        </div>

        <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <p style="margin: 0; font-size: 14px;">
            <strong>⚠️ Important:</strong>
            <ul style="margin: 10px 0; padding-left: 20px;">
              <li>Do not share this OTP with anyone</li>
              <li>This OTP is valid for ${expiresIn} minutes only</li>
              <li>If you did not request this change, please ignore this email</li>
            </ul>
          </p>
        </div>

        <p style="color: #6c757d; font-size: 14px;">
          For security reasons, never share your OTP with anyone, including NOVAA staff.
        </p>

        <br/>
        <p>Regards,<br/><b>NOVAA Security Team</b></p>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
};

/**
 * Send College Email Change Security Notification
 * Sent to the OLD college email address after a successful change
 */
exports.sendCollegeEmailChangedNotification = async ({ to, oldEmail, newEmail, collegeName, collegeId, changedAt }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `Security Alert: Official Email Changed - ${collegeName || "Your Institution"}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #dc3545;">⚠️ Security Alert: Official Email Changed</h2>

        <p>Dear Administrator,</p>
        <p>This is a security notification for <b>${collegeName || "your institution"}</b>.</p>

        <div style="background: #f8d7da; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc3545;">
          <h3 style="margin-top: 0; color: #721c24;">Email Change Details</h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #f5c6cb;"><strong>Old Email:</strong></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #f5c6cb; text-align: right;">${oldEmail}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; border-bottom: 1px solid #f5c6cb;"><strong>New Email:</strong></td>
              <td style="padding: 10px 0; border-bottom: 1px solid #f5c6cb; text-align: right;">${newEmail}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0;"><strong>Changed At:</strong></td>
              <td style="padding: 10px 0; text-align: right;">${changedAt || new Date().toISOString()}</td>
            </tr>
          </table>
        </div>

        <p>This change was initiated by a college administrator. If you did not request this change, please contact your administrator immediately.</p>

        <p style="color: #6c757d; font-size: 14px;">
          Note: This email address is your institution's official email. Your login identity has not been affected.
        </p>

        <br/>
        <p>Regards,<br/><b>NOVAA Security Team</b></p>

        <p style="color: #6c757d; font-size: 12px;">This is an automated security notification. Please do not reply to this email.</p>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ College email change notification sent to old email", {
      recipient: to.split("@")[0] + "@***",
      messageId: info.messageId,
    });
    return { success: true };
  } catch (error) {
    logger.logError("❌ Failed to send college email change notification", {
      error: error.message,
      code: error.code,
    });
    return { success: false, error: error.message };
  }
};

/**
 * Send College Email Change Confirmation
 * Sent to the NEW college email address after a successful change
 */
exports.sendCollegeEmailChangeConfirmation = async ({ to, newEmail, collegeName, collegeId, changedAt }) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `✅ Your Official Email Has Been Updated - ${collegeName || "Your Institution"}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #28a745;">✅ Email Change Confirmed</h2>

        <p>Hello,</p>
        <p>The official college email address for <b>${collegeName || "your institution"}</b> has been successfully updated.</p>

        <div style="background: #e8f5e9; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px solid #4caf50;">
          <h3 style="margin-top: 0; color: #1b5e20;">New Official Email</h3>
          <p style="font-size: 1.2rem; color: #1b5e20; font-weight: 600; margin: 0;">
            ${newEmail}
          </p>
        </div>

        <div style="background: #e3f2fd; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <h4 style="margin-top: 0; color: #1565c0;">What Happens Next?</h4>
          <ul style="margin: 10px 0; padding-left: 20px; color: #495057;">
            <li>This email address is now the institution's official email</li>
            <li>All future communications will be sent to this address</li>
            <li>Your administrator login identity remains unchanged</li>
            <li>Review the security notification sent to the previous email</li>
          </ul>
        </div>

        <p>If you have any questions, please contact your administrator.</p>

        <br/>
        <p>Regards,<br/><b>NOVAA Security Team</b></p>

        <p style="color: #6c757d; font-size: 12px;">This is an automated message. Please do not reply to this email.</p>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ College email change confirmation sent to new email", {
      recipient: to.split("@")[0] + "@***",
      messageId: info.messageId,
    });
    return { success: true };
  } catch (error) {
    logger.logError("❌ Failed to send college email change confirmation", {
      error: error.message,
      code: error.code,
    });
    return { success: false, error: error.message };
  }
};

/**
 * Send Document Rejection Email with Secure Re-upload Link
 */
exports.sendDocumentRejectionEmail = async ({
  to,
  studentName,
  collegeName,
  collegeId,
  documentTypeLabel,
  reason,
  reuploadUrl,
  expiresAt,
}) => {
  if (!collegeId) {
    throw new Error("collegeId is required for sending emails");
  }

  const { transporter, fromName, fromEmail } = await getCollegeTransporter(collegeId);

  const formattedExpiry = expiresAt
    ? new Date(expiresAt).toLocaleDateString("en-IN", {
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "72 hours";

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject: `Action Required: Re-upload ${documentTypeLabel} - ${collegeName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b; line-height: 1.6;">
        <div style="background: linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%); color: #ffffff; padding: 25px; border-radius: 10px 10px 0 0; text-align: center;">
          <h2 style="margin: 0; font-size: 22px;">Document Verification Update</h2>
          <p style="margin: 5px 0 0; font-size: 14px; opacity: 0.9;">${collegeName}</p>
        </div>

        <div style="background: #ffffff; padding: 30px; border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 10px 10px;">
          <p style="font-size: 16px;">Dear <b>${studentName}</b>,</p>

          <p>
            During the admission verification process for your application at <b>${collegeName}</b>,
            your submitted document <b>"${documentTypeLabel}"</b> was not accepted and requires replacement.
          </p>

          <div style="background: #fff1f2; border: 1px solid #fecdd3; border-left: 4px solid #e11d48; border-radius: 8px; padding: 15px; margin: 20px 0;">
            <h4 style="margin: 0 0 6px; color: #9f1239; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em;">
              ⚠️ Reason for Document Rejection:
            </h4>
            <p style="margin: 0; color: #be123c; font-size: 15px; font-weight: 500;">
              ${reason || "Please provide a clearer and valid copy of this document."}
            </p>
          </div>

          <p style="font-size: 15px;">
            Please click the button below to upload a fresh, clear copy of this document directly from your phone or computer. 
            <b>No login or password is required.</b>
          </p>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${reuploadUrl}"
               style="background: #2563eb; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 15px; display: inline-block; box-shadow: 0 4px 10px rgba(37, 99, 235, 0.25);">
              📤 Upload Corrected Document
            </a>
          </div>

          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; font-size: 13px; color: #64748b;">
            <p style="margin: 0 0 6px;"><b>⏳ Link Validity:</b> This secure link is valid until <b>${formattedExpiry}</b>.</p>
            <p style="margin: 0 0 6px;"><b>📄 Supported Formats:</b> PDF, JPG, JPEG, PNG, DOC, DOCX (Max 10MB).</p>
            <p style="margin: 0;">If the button above does not work, copy and paste this link into your browser:<br/>
              <a href="${reuploadUrl}" style="color: #2563eb; word-break: break-all;">${reuploadUrl}</a>
            </p>
          </div>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 25px 0;" />

          <p style="font-size: 13px; color: #64748b; margin: 0; text-align: center;">
            This is an automated notification from the Admission Office of ${collegeName}. Please do not reply directly to this email.
          </p>
        </div>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Document rejection email sent with re-upload link", {
      recipient: to.split("@")[0] + "@***",
      messageId: info.messageId,
    });
    return { success: true };
  } catch (error) {
    logger.logError("❌ Failed to send document rejection email", {
      error: error.message,
      code: error.code,
    });
    return { success: false, error: error.message };
  }
};

/**
 * Send Super Admin email alert when a new inquiry is submitted
 */
exports.sendSuperAdminInquiryAlert = async ({ inquiry }) => {
  try {
    let superAdminEmail = process.env.SUPER_ADMIN_EMAIL;
    if (!superAdminEmail) {
      const User = require("../models/user.model");
      const superAdmin = await User.findOne({ role: "SUPER_ADMIN" }).select("email").lean();
      if (superAdmin?.email) {
        superAdminEmail = superAdmin.email;
      }
    }

    if (!superAdminEmail) {
      logger.logWarn("⚠️ No Super Admin email found for inquiry alert");
      return { success: false, reason: "SUPER_ADMIN_EMAIL_NOT_CONFIGURED" };
    }

    const { transporter, fromName, fromEmail } = await getGlobalTransporter();

    const mailOptions = {
      from: `"${fromName || "Smart College System"}" <${fromEmail}>`,
      to: superAdminEmail,
      subject: `🔔 New College Enquiry: ${inquiry.institutionName} [${inquiry.inquiryNumber}]`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background: #ffffff;">
          <div style="border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 20px;">
            <h2 style="color: #1e293b; margin: 0; font-size: 20px;">📬 New College Enquiry Received</h2>
            <p style="color: #64748b; margin: 4px 0 0; font-size: 14px;">Reference: <strong style="color: #2563eb;">${inquiry.inquiryNumber}</strong></p>
          </div>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px;">
            <tr>
              <td style="padding: 8px 0; color: #64748b; width: 140px;"><b>Institution:</b></td>
              <td style="padding: 8px 0; color: #1e293b; font-weight: bold;">${inquiry.institutionName}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #64748b;"><b>Contact Name:</b></td>
              <td style="padding: 8px 0; color: #1e293b;">${inquiry.firstName} ${inquiry.lastName}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #64748b;"><b>Role / Designation:</b></td>
              <td style="padding: 8px 0; color: #1e293b; text-transform: capitalize;">${inquiry.role}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #64748b;"><b>Email Address:</b></td>
              <td style="padding: 8px 0; color: #1e293b;"><a href="mailto:${inquiry.email}" style="color: #2563eb;">${inquiry.email}</a></td>
            </tr>
            ${inquiry.phone ? `
            <tr>
              <td style="padding: 8px 0; color: #64748b;"><b>Phone Number:</b></td>
              <td style="padding: 8px 0; color: #1e293b;">${inquiry.phone}</td>
            </tr>
            ` : ""}
            <tr>
              <td style="padding: 8px 0; color: #64748b;"><b>Submitted At:</b></td>
              <td style="padding: 8px 0; color: #1e293b;">${new Date(inquiry.createdAt || Date.now()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
            </tr>
          </table>

          <div style="background: #f8fafc; border-left: 4px solid #2563eb; padding: 12px 16px; border-radius: 4px; margin-bottom: 20px;">
            <p style="margin: 0 0 6px; color: #475569; font-weight: bold; font-size: 13px;">Message / Enquiry Details:</p>
            <p style="margin: 0; color: #1e293b; font-size: 14px; white-space: pre-wrap; line-height: 1.5;">${inquiry.message}</p>
          </div>

          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 12px; color: #94a3b8; margin: 0; text-align: center;">
            This is an automated alert generated by Smart College Portal when a visitor submits the Contact Us form on the landing page.
          </p>
        </div>
      `,
    };

    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Super Admin enquiry alert email sent", {
      inquiryNumber: inquiry.inquiryNumber,
      messageId: info.messageId,
    });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.logError("❌ Failed to send Super Admin enquiry alert email", {
      error: error.message,
      inquiryNumber: inquiry?.inquiryNumber,
    });
    return { success: false, error: error.message };
  }
};

/**
 * Send automated acknowledgement confirmation email to the applicant who submitted the enquiry
 */
exports.sendInquiryAcknowledgementEmail = async ({ inquiry }) => {
  try {
    if (!inquiry || !inquiry.email) {
      logger.logWarn("⚠️ Cannot send enquiry acknowledgement email: missing recipient email");
      return { success: false, reason: "MISSING_RECIPIENT_EMAIL" };
    }

    const { transporter, fromName, fromEmail } = await getGlobalTransporter();

    const senderName = fromName || "NOVAA Smart College ERP";
    const recipientName = `${inquiry.firstName || ""} ${inquiry.lastName || ""}`.trim() || "Valued Educator";
    const institutionName = inquiry.institutionName || "your institution";
    const refNumber = inquiry.inquiryNumber || "N/A";

    const mailOptions = {
      from: `"${senderName}" <${fromEmail}>`,
      to: inquiry.email,
      subject: `Thank you for contacting NOVAA Smart College [${refNumber}]`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff; color: #1e293b;">
          <!-- Header Banner -->
          <div style="border-bottom: 2px solid #0f3a4a; padding-bottom: 16px; margin-bottom: 20px;">
            <h1 style="color: #0f3a4a; margin: 0 0 6px 0; font-size: 22px; font-weight: 700;">NOVAA Smart College ERP</h1>
            <p style="color: #64748b; margin: 0; font-size: 14px;">Enquiry Acknowledgement & Confirmation</p>
          </div>

          <!-- Greeting -->
          <p style="font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
            Dear <strong>${recipientName}</strong>,
          </p>

          <p style="font-size: 15px; line-height: 1.6; color: #334155; margin: 0 0 16px 0;">
            Thank you for your interest in <strong>NOVAA Smart College ERP</strong>. We have successfully received your enquiry regarding <strong>${institutionName}</strong>.
          </p>

          <!-- Reference Callout -->
          <div style="background: #f0fdfa; border: 1px solid #ccfbf1; border-left: 4px solid #0d9488; padding: 14px 18px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; text-transform: uppercase; color: #0f766e; letter-spacing: 0.05em;">Your Enquiry Reference Number</p>
            <p style="margin: 0; font-size: 18px; font-weight: 700; color: #115e59; font-family: monospace;">${refNumber}</p>
          </div>

          <!-- Summary Table -->
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
            <h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 700; color: #0f3a4a; text-transform: uppercase; letter-spacing: 0.03em;">Submission Summary</h3>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr>
                <td style="padding: 6px 0; color: #64748b; width: 130px;"><b>Institution:</b></td>
                <td style="padding: 6px 0; color: #1e293b; font-weight: 600;">${institutionName}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;"><b>Role / Title:</b></td>
                <td style="padding: 6px 0; color: #1e293b; text-transform: capitalize;">${inquiry.role || "Administrator"}</td>
              </tr>
              ${inquiry.phone ? `
              <tr>
                <td style="padding: 6px 0; color: #64748b;"><b>Contact Phone:</b></td>
                <td style="padding: 6px 0; color: #1e293b;">${inquiry.phone}</td>
              </tr>
              ` : ""}
              <tr>
                <td style="padding: 6px 0; color: #64748b;"><b>Submitted On:</b></td>
                <td style="padding: 6px 0; color: #1e293b;">${new Date(inquiry.createdAt || Date.now()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
              </tr>
            </table>
          </div>

          <!-- Next Steps & SLA -->
          <div style="margin-bottom: 24px;">
            <h3 style="margin: 0 0 8px 0; font-size: 15px; font-weight: 700; color: #0f3a4a;">What happens next?</h3>
            <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 8px 0;">
              1. Our institutional onboarding team is reviewing your requirements.
            </p>
            <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 8px 0;">
              2. A product specialist will contact you within <strong>24 business hours</strong> to schedule a live demonstration, discuss module fit, and answer any questions.
            </p>
            <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0;">
              3. If you have any immediate questions or priority requirements, feel free to reply directly to this email.
            </p>
          </div>

          <!-- Footer -->
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0 16px 0;" />
          <div style="font-size: 12px; color: #94a3b8; line-height: 1.5; text-align: center;">
            <p style="margin: 0 0 4px 0;">© ${new Date().getFullYear()} NOVAA Smart College ERP. All rights reserved.</p>
            <p style="margin: 0;">This is an automated confirmation sent to ${inquiry.email}.</p>
          </div>
        </div>
      `,
    };

    const info = await transporter.sendMail(mailOptions);
    logger.logInfo("✅ Enquiry acknowledgement email sent to applicant", {
      inquiryNumber: inquiry.inquiryNumber,
      recipientEmail: inquiry.email,
      messageId: info.messageId,
    });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.logError("❌ Failed to send enquiry acknowledgement email to applicant", {
      error: error.message,
      inquiryNumber: inquiry?.inquiryNumber,
      recipientEmail: inquiry?.email,
    });
    return { success: false, error: error.message };
  }
};

