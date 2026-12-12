export function useSingleFileAuthState(fileName: string): Promise<{
    state: {
        creds: any;
        keys: {
            get: (type: string, ids: string[]) => Record<string, any>;
            set: (data: Record<string, Record<string, any>>) => void;
        };
    };
    saveCreds: () => Promise<void>;
    flush: () => Promise<void>;
}>;
