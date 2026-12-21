import { useCallback, useContext, useEffect, useRef, useState } from "react";
import DBContext from "../contexts/DBContext";
import { collection, getDocs, limit, orderBy, query, startAfter } from "firebase/firestore";

export default function usePaginatedCardList({ skip }) {
    const db = useContext(DBContext);
    const [entries, setEntries] = useState([]);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const pending = useRef(false);
    const cursor = useRef(null);

    const loadMore = useCallback(async () => {
        if (skip || pending.current || !hasMore) return;
        pending.current = true;
        setLoading(true);
        setFailed(false);
        try {
            const page = cursor.current ? [startAfter(cursor.current), limit(5)] : [limit(10)];
            const result = await getDocs(query(collection(db, "days"), orderBy("day", "desc"), ...page));
            const items = result.docs.map((item) => item.data());
            cursor.current = result.docs[result.docs.length - 1];
            setEntries((prev) => [...prev, ...items]);
            setHasMore(!result.empty);
        } catch {
            setFailed(true);
        } finally {
            pending.current = false;
            setLoading(false);
        }
    }, [skip, db, hasMore]);

    useEffect(() => { loadMore(); }, [loadMore]);
    return { entries, loading, failed, loadMore: hasMore ? loadMore : null };
}
