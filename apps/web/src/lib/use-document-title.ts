import { useEffect } from "react";

/** 浏览器标签页的标题，站名固定跟在后面。 */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Artkeep` : "Artkeep";
  }, [title]);
}
