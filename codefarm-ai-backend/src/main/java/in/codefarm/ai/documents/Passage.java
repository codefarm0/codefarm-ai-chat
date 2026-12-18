package in.codefarm.ai.documents;

import java.util.UUID;

/**
 * @param page null for formats without pages
 * @param heading the headings above it, or null
 * @param meaningRank its place in the search by meaning, or null if it wasn't found that way
 * @param wordRank the same for the search by words
 * @param similarity cosine similarity to the question, or null if it wasn't found by meaning
 */
public record Passage(
        UUID documentId,
        String fileName,
        int chunkIndex,
        Integer page,
        String heading,
        String text,
        double score,
        Double similarity,
        Integer meaningRank,
        Integer wordRank) {}
