import React, { useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import { Container } from "react-bootstrap";
import { FaUniversity } from "react-icons/fa";
import PublicEnquiryFormContainer from "../../components/enquiry/PublicEnquiryFormContainer";
import "../../components/enquiry/enquiryTheme.css";

export default function PublicEnquiryPage() {
  const { collegeCode } = useParams();
  const [collegeName, setCollegeName] = useState("");

  useEffect(() => {
    document.title = collegeName ? `${collegeName} - Enquiry` : "Enquiry";
  }, [collegeName]);

  const handleFormLoaded = useCallback((info) => {
    setCollegeName(info?.collegeName || "");
  }, []);

  return (
    <div className="enq-public-shell enq-page py-4 py-md-5 px-3">
      <Container style={{ maxWidth: "680px" }}>
        <header className="text-center mb-4">
          <div
            className="d-inline-flex align-items-center justify-content-center rounded-circle text-white mb-2 shadow-sm"
            style={{
              width: "52px",
              height: "52px",
              background: "linear-gradient(135deg, #0f3a4a 0%, #164e63 100%)",
              border: "2px solid #3db5e6",
            }}
            aria-hidden="true"
          >
            <FaUniversity size={22} />
          </div>
          {collegeName && (
            <>
              <h4 className="fw-bold mb-1" style={{ color: "#0f3a4a" }}>
                {collegeName}
              </h4>
              <p className="small text-muted mb-0">
                Admissions Enquiry Portal
              </p>
            </>
          )}
        </header>

        <main>
          <PublicEnquiryFormContainer
            collegeCode={collegeCode}
            sourceChannel="NOVAA_LINK"
            onFormLoaded={handleFormLoaded}
          />
        </main>
      </Container>
    </div>
  );
}
