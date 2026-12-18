package in.codefarm.ai.documents.service;

import java.util.List;

/** @param pageCount null for formats without pages */
record ExtractedText(List<Block> blocks, Integer pageCount) {

    /**
     * A paragraph, a list, a table or a code block.
     *
     * @param heading the headings above it, such as "Setup > Ports", or null
     * @param page null for formats without pages
     */
    record Block(String text, String heading, Integer page) {}
}
