import React, { useEffect, useRef, useCallback } from "react";
import { useParams } from "react-router-dom";
import PublicEnquiryFormContainer from "../../components/enquiry/PublicEnquiryFormContainer";

export default function EmbedEnquiryPage() {
  const { collegeCode } = useParams();
  const heightSentRef = useRef(0);
  const resizeObserverRef = useRef(null);
  const formContainerRef = useRef(null);

  const postHeight = useCallback(() => {
    if (!formContainerRef.current) return;
    const height = Math.ceil(formContainerRef.current.scrollHeight);
    if (height !== heightSentRef.current && height > 0) {
      heightSentRef.current = height;
      try {
        window.parent.postMessage(
          { type: "novaa-enquiry-height", height },
          "*"
        );
      } catch {
        // Ignore postMessage errors (e.g., cross-origin restrictions)
      }
    }
  }, []);

  useEffect(() => {
    postHeight();

    if (typeof ResizeObserver !== "undefined" && formContainerRef.current) {
      resizeObserverRef.current = new ResizeObserver(() => {
        postHeight();
      });
      resizeObserverRef.current.observe(formContainerRef.current);
    }

    window.addEventListener("resize", postHeight);

    return () => {
      if (resizeObserverRef.current) {
        resizeObserverRef.current.disconnect();
      }
      window.removeEventListener("resize", postHeight);
    };
  }, [postHeight]);

  return (
    <div
      ref={formContainerRef}
      className="bg-transparent"
      style={{ minHeight: "100vh", width: "100%" }}
      data-testid="embed-enquiry-page"
    >
      <PublicEnquiryFormContainer
        collegeCode={collegeCode}
        sourceChannel="EXTERNAL_EMBED"
        onHeightChange={postHeight}
      />
    </div>
  );
}
