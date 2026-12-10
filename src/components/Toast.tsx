import React, { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, R } from '../theme';

type Kind = 'ok' | 'err' | 'info';
const ToastCtx = createContext<(msg: string, kind?: Kind) => void>(() => undefined);

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; kind: Kind } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((msg: string, kind: Kind = 'info') => {
    setToast({ msg, kind });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), kind === 'err' ? 6000 : 3000);
  }, []);

  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast ? (
        <View pointerEvents="none" style={styles.wrap}>
          <View
            style={[
              styles.toast,
              { backgroundColor: toast.kind === 'err' ? C.neg : toast.kind === 'ok' ? C.ink : '#3B3F55' },
            ]}
          >
            <Text style={styles.text}>{toast.msg}</Text>
          </View>
        </View>
      ) : null}
    </ToastCtx.Provider>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 96, alignItems: 'center', paddingHorizontal: 16 },
  toast: { maxWidth: 520, borderRadius: R.md, paddingHorizontal: 16, paddingVertical: 12 },
  text: { color: C.white, fontSize: 14, fontWeight: '600', textAlign: 'center' },
});
