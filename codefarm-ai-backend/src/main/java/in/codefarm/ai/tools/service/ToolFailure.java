package in.codefarm.ai.tools.service;

/** A tool that couldn't do its job, with a reason the model and the user may read. */
class ToolFailure extends RuntimeException {

    ToolFailure(String reason) {
        super(reason);
    }
}
