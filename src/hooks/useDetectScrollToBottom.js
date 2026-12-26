import { useEffect } from "react";

export default function useDetectScrollToBottom(loadMore) {
    useEffect(() => {
        if (!loadMore) return;
        function scroll() {
            if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 500) {
                loadMore();
            }
        }
        window.addEventListener("scroll", scroll);
        return () => window.removeEventListener("scroll", scroll);
    }, [loadMore]);
}
