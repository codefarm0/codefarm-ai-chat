package in.codefarm.ai.documents;

import java.util.UUID;

/**
 * Which files a search may use (ADR 018). Library files are always in it.
 *
 * @param allProjects files of every project, for the search on the Documents page
 * @param projectId files of this project, or null
 * @param conversationId files sent in this chat, or null
 */
public record Scope(boolean allProjects, UUID projectId, UUID conversationId) {

    /** What a chat may use: the library, its project and its own files. */
    public static Scope chat(UUID conversationId, UUID projectId) {
        return new Scope(false, projectId, conversationId);
    }

    /** Library and project files, but no chat's files. */
    public static Scope everythingButChats() {
        return new Scope(true, null, null);
    }
}
