import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import Pagination from "../../components/Pagination";

describe("Pagination shared component", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("uses high-contrast active styling and wrapping layout for mobile", async () => {
    const setPage = vi.fn();
    await act(async () => {
      root.render(<Pagination page={2} totalPages={8} setPage={setPage} />);
    });

    const activeBtn = container.querySelector('button[aria-current="page"]');
    expect(activeBtn).toBeTruthy();
    expect(activeBtn.style.background).toBe("rgb(15, 58, 74)");
    expect(activeBtn.style.color).toBe("rgb(255, 255, 255)");

    const pagesRow = container.querySelector(".erp-pagination__pages");
    expect(pagesRow.style.flexWrap).toBe("wrap");
  });
});
