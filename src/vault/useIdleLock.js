import { useEffect, useRef } from "react";

export const IDLE_MS = 15 * 60 * 1000;

export function useIdleLock(onLock) {
    const callback = useRef(onLock);
    callback.current = onLock;
    useEffect(() => {
        let timer;
        let expired = false;
        let deadline = Date.now() + IDLE_MS;
        function check() {
            if (expired) return;
            clearTimeout(timer);
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
                expired = true;
                callback.current();
            } else {
                timer = setTimeout(check, remaining);
            }
        }
        function activity() {
            if (Date.now() < deadline) deadline = Date.now() + IDLE_MS;
            check();
        }
        const events = ["pointerdown", "keydown", "input", "wheel", "touchmove"];
        events.forEach((name) => window.addEventListener(name, activity));
        document.addEventListener("visibilitychange", check);
        window.addEventListener("pageshow", check);
        check();
        return () => {
            clearTimeout(timer);
            events.forEach((name) => window.removeEventListener(name, activity));
            document.removeEventListener("visibilitychange", check);
            window.removeEventListener("pageshow", check);
        };
    }, []);
}
