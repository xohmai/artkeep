import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { parseLibrarySearch } from "@/lib/library-search";
import { LibraryPage } from "@/components/library/library-page";

export const Route = createFileRoute("/_app/")({
  validateSearch: parseLibrarySearch,
  component: LibraryRoute,
});

function LibraryRoute() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  return (
    <LibraryPage
      search={search}
      onChange={(patch) => void navigate({ from: "/", to: "/", search: { ...search, ...patch }, replace: true })}
    />
  );
}
