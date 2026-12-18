package in.codefarm.ai.storage;

/** All methods throw {@code STORAGE_UNAVAILABLE} if the storage can't be reached. */
public interface ObjectStorage {

    void put(String key, byte[] content, String contentType);

    byte[] get(String key);

    /** Does nothing if it is gone already. */
    void delete(String key);
}
