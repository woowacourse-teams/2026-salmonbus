import { useId, useRef, type Ref } from "react";
import { RouteRow } from "@/shared/components/RouteRow";
import type { ListedRoute } from "@/shared/route-list/newRoutePolicy";
import type { RouteSelection, SearchView } from "../displayPolicy";
import {
  EMPTY_DESCRIPTION,
  EMPTY_TITLE,
  IN_SERVICE_TITLE,
  LOAD_FAILED_NOTICE,
  LOADING_NOTICE,
  RELOAD_LABEL,
  RETRY_LABEL,
  UNMATCHED_NOTICE,
  searchStatusLabelOf,
} from "../routeSearchCopy";
import * as styles from "./SearchResults.css";
import { useNewBadgeHop } from "./useNewBadgeHop";
import refreshIcon from "@/shared/assets/icons/refresh.svg";

interface SearchResultsProps {
  view: SearchView;
  onSelect: (selection: RouteSelection) => void;
  onRetry: () => void;
  newBadgeHopKey: string | null;
}

export function SearchResults({ view, onSelect, onRetry, newBadgeHopKey }: SearchResultsProps) {
  // 검색 결과가 사라졌다가 다시 나타나도 같은 입력에 NEW 배지 애니메이션이 반복되지 않도록 실행 기록을 이 컴포넌트에 보관한다.
  const sectionRef = useRef<HTMLElement>(null);
  useNewBadgeHop(sectionRef, newBadgeHopKey);

  return (
    <>
      {/* 화면 낭독기가 검색 결과를 두 번 읽지 않도록 화면에 표시하는 문구에는 aria-hidden을 지정한다. */}
      <p className={styles.status} role="status">
        {searchStatusLabelOf(view)}
      </p>
      {renderView(view, onSelect, onRetry, sectionRef)}
    </>
  );
}

function renderView(
  view: SearchView,
  onSelect: SearchResultsProps["onSelect"],
  onRetry: () => void,
  sectionRef: Ref<HTMLElement>,
) {
  switch (view.kind) {
    case "empty":
      return (
        <div className={styles.emptyNotice}>
          <div aria-hidden="true">
            <h2 className={styles.emptyTitle}>{EMPTY_TITLE}</h2>
            <p className={styles.emptyDescription}>{EMPTY_DESCRIPTION}</p>
          </div>
          <RetryButton label={RELOAD_LABEL} onRetry={onRetry} />
        </div>
      );
    case "loading":
      return (
        <p className={styles.loadingNotice} aria-hidden="true">
          {LOADING_NOTICE}
        </p>
      );
    case "error":
      return (
        <div className={styles.errorNotice}>
          <p className={styles.errorMessage} aria-hidden="true">
            {LOAD_FAILED_NOTICE}
          </p>
          <RetryButton label={RETRY_LABEL} onRetry={onRetry} />
        </div>
      );
    case "unmatched":
      return (
        <p className={styles.notice} aria-hidden="true">
          {UNMATCHED_NOTICE}
        </p>
      );
    case "all":
    case "matched":
      return <InServiceSection ref={sectionRef} routes={view.routes} onSelect={onSelect} />;
  }
}

function RetryButton({ label, onRetry }: { label: string; onRetry: () => void }) {
  // 누르는 순간 검색창 포커스가 빠지면 키패드가 내려가면서 버튼이 움직이고 클릭이 취소된다
  return (
    <button
      className={styles.retryButton}
      type="button"
      onPointerDown={(event) => event.preventDefault()}
      onClick={onRetry}
    >
      <img src={refreshIcon} width={14} height={14} alt="" />
      {label}
    </button>
  );
}

interface InServiceSectionProps {
  ref: Ref<HTMLElement>;
  routes: ListedRoute[];
  onSelect: SearchResultsProps["onSelect"];
}

function InServiceSection({ ref, routes, onSelect }: InServiceSectionProps) {
  const titleId = useId();

  return (
    <section ref={ref} className={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.sectionTitle}>
        {IN_SERVICE_TITLE}
      </h2>
      <ul className={styles.list}>
        {routes.map((route, position) => (
          <li key={route.id}>
            <RouteRow route={route} onSelect={() => onSelect({ route, position, listedCount: routes.length })} />
          </li>
        ))}
      </ul>
    </section>
  );
}
