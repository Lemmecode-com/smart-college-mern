import React, { useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import { Container } from "react-bootstrap";
import { FaUniversity } from "react-icons/fa";
import PublicEnquiryFormContainer from "../../components/enquiry/PublicEnquiryFormContainer";

export default function PublicEnquiryPage() {
  const { collegeCode } = useParams();
  const [collegeInfo, setCollegeInfo] = useState({
    collegeName: "",
    collegeLogo: "",
  });

  useEffect(() => {
    document.title = collegeInfo.collegeName
      ? `${collegeInfo.collegeName} - Enquiry`
      : "Enquiry";
  }, [collegeInfo.collegeName]);

  const handleFormLoaded = useCallback((info) => {
    setCollegeInfo({
      collegeName: info?.collegeName || "",
      collegeLogo: info?.collegeLogo || "",
    });
  }, []);

  return (
    <div className="min-vh-100 bg-light py-4 px-3">
      <Container style={{ maxWidth: "640px" }}>
        <div className="text-center mb-4">
          {collegeInfo.collegeLogo ? (
            <img
              src={collegeInfo.collegeLogo}
              alt={collegeInfo.collegeName || "College Logo"}
              className="mb-2 rounded"
              style={{ maxHeight: "56px", objectFit: "contain" }}
            />
          ) : (
            <div
              className="d-inline-flex align-items-center justify-content-center rounded-circle text-white mb-2"
              style={{
                width: "48px",
                height: "48px",
                backgroundColor: "#0f3a4a",
              }}
            >
              <FaUniversity size={22} />
            </div>
          )}
          {collegeInfo.collegeName && (
            <h4 className="fw-bold mb-0" style={{ color: "#0f3a4a" }}>
              {collegeInfo.collegeName}
            </h4>
          )}
        </div>

        <PublicEnquiryFormContainer
          collegeCode={collegeCode}
          sourceChannel="NOVAA_LINK"
          onFormLoaded={handleFormLoaded}
        />
      </Container>
    </div>
  );
}
