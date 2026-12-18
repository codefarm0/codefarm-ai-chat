package in.codefarm.ai.support;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.storage.ObjectStorage;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** The real one has its own test. */
public class InMemoryStorage implements ObjectStorage {

    public final Map<String, byte[]> files = new ConcurrentHashMap<>();
    public volatile boolean down;

    @Override
    public void put(String key, byte[] content, String contentType) {
        check();
        files.put(key, content);
    }

    @Override
    public byte[] get(String key) {
        check();
        return files.get(key);
    }

    @Override
    public void delete(String key) {
        check();
        files.remove(key);
    }

    private void check() {
        if (down) {
            throw new ApiException(ErrorCode.STORAGE_UNAVAILABLE, "Can't reach the file storage.");
        }
    }
}
