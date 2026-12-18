package in.codefarm.ai.common.web;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import java.net.URI;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Turns every failure into the contract's problem details. Unexpected ones never leak their message. */
@RestControllerAdvice
class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    record FieldProblem(String field, String message) {}

    @ExceptionHandler(ApiException.class)
    ProblemDetail handleApiException(ApiException e) {
        return problem(e.code(), e.code().status(), e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    ProblemDetail handleUnexpected(Exception e) {
        log.error("Unhandled exception", e);
        return problem(ErrorCode.INTERNAL, ErrorCode.INTERNAL.status(), null);
    }

    @Override
    protected ResponseEntity<Object> handleMaxUploadSizeExceededException(
            MaxUploadSizeExceededException e, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        return new ResponseEntity<>(problem(ErrorCode.FILE_TOO_LARGE, ErrorCode.FILE_TOO_LARGE.status(), "Files can be up to 25 MB."),
                headers, ErrorCode.FILE_TOO_LARGE.status());
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException e, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<FieldProblem> errors = e.getBindingResult().getFieldErrors().stream()
                .map(f -> new FieldProblem(f.getField(), f.getDefaultMessage()))
                .toList();
        ProblemDetail body = problem(ErrorCode.VALIDATION_FAILED, status, errors.isEmpty() ? null : errors.getFirst().message());
        body.setProperty("errors", errors);
        return new ResponseEntity<>(body, headers, status);
    }

    /** Everything Spring MVC itself refuses: unknown paths, wrong methods, unreadable JSON. */
    @Override
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception e, Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        ErrorCode code = codeFor(status);
        if (status.is5xxServerError()) {
            log.error("Request failed", e);
        }
        return new ResponseEntity<>(problem(code, status, notBuilt(e) ? "This isn't available yet." : null), headers, status);
    }

    /** The finished web app already offers actions whose endpoints come in later milestones. */
    private static boolean notBuilt(Exception e) {
        return e instanceof NoResourceFoundException || e instanceof HttpRequestMethodNotSupportedException;
    }

    private static ErrorCode codeFor(HttpStatusCode status) {
        if (status.is5xxServerError()) {
            return ErrorCode.INTERNAL;
        }
        return status.value() == HttpStatus.NOT_FOUND.value() ? ErrorCode.NOT_FOUND : ErrorCode.VALIDATION_FAILED;
    }

    private static ProblemDetail problem(ErrorCode code, HttpStatusCode status, String detail) {
        ProblemDetail problem = ProblemDetail.forStatus(status);
        problem.setType(URI.create("https://codefarm.local/problems/" + code.name().toLowerCase().replace('_', '-')));
        problem.setTitle(code.title());
        problem.setDetail(detail);
        problem.setProperty("code", code);
        return problem;
    }
}
