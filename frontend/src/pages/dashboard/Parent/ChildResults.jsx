import StudentResults from "../Student/StudentResults";

/**
 * Parent-scoped view of a linked student's published academic results.
 * Reuses StudentResults in parent mode, deriving studentId from route params.
 */
export default function ChildResults() {
  return <StudentResults mode="parent" />;
}
