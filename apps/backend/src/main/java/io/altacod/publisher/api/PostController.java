package io.altacod.publisher.api;

import io.altacod.publisher.channel.ChannelType;
import io.altacod.publisher.api.PostService.DeliveryRequest;
import java.util.List;
import io.altacod.publisher.api.dto.PageResponse;
import io.altacod.publisher.api.dto.PostPayload;
import io.altacod.publisher.api.dto.PostResponse;
import io.altacod.publisher.post.PostStatus;
import io.altacod.publisher.security.SecurityUserPrincipal;
import io.altacod.publisher.web.ActiveWorkspace;
import jakarta.validation.Valid;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/posts")
public class PostController {

    private final PostService postService;

    public PostController(PostService postService) {
        this.postService = postService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PostResponse create(
            @ActiveWorkspace Long workspaceId,
            @AuthenticationPrincipal SecurityUserPrincipal principal,
            @RequestHeader(name = "X-Local-Post-Id", required = false) String localId,
            @Valid @RequestBody PostPayload payload
    ) {
        return postService.create(workspaceId, principal.getId(), localId, payload);
    }

    @GetMapping
    public PageResponse<PostResponse> list(
            @ActiveWorkspace Long workspaceId,
            @RequestParam(required = false) PostStatus status,
            @RequestParam(required = false) String q,
            @PageableDefault(size = 20) Pageable pageable
    ) {
        return PageResponse.from(postService.list(workspaceId, status, q, pageable));
    }

    @GetMapping("/{id}")
    public PostResponse get(@ActiveWorkspace Long workspaceId, @PathVariable Long id) {
        return postService.get(workspaceId, id);
    }

    @GetMapping("/channel-delivery/{channel}")
    public PageResponse<PostService.DeliveryCandidate> channelCandidates(@ActiveWorkspace Long workspaceId,
            @AuthenticationPrincipal SecurityUserPrincipal principal, @PathVariable ChannelType channel,
            @PageableDefault(size = 20) Pageable pageable) {
        return PageResponse.from(postService.channelCandidates(workspaceId, principal.getId(), channel, pageable));
    }

    @PostMapping("/channel-delivery/{channel}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void requestChannelDelivery(@ActiveWorkspace Long workspaceId,
            @AuthenticationPrincipal SecurityUserPrincipal principal, @PathVariable ChannelType channel,
            @Valid @RequestBody DeliveryBatch batch) {
        postService.requestChannelDelivery(workspaceId, principal.getId(), channel, batch.posts());
    }

    public record DeliveryBatch(
            @jakarta.validation.constraints.NotEmpty @jakarta.validation.constraints.Size(max = 100)
            List<@jakarta.validation.constraints.NotNull @Valid DeliveryRequest> posts) {}

    @PutMapping("/{id}")
    public PostResponse update(
            @ActiveWorkspace Long workspaceId,
            @PathVariable Long id,
            @RequestHeader(name = "X-Post-Revision", required = false) Long contentRevision,
            @Valid @RequestBody PostPayload payload
    ) {
        return postService.update(workspaceId, id, contentRevision, payload);
    }

    @PatchMapping("/{id}/unpublish")
    public PostResponse unpublish(
            @ActiveWorkspace Long workspaceId,
            @AuthenticationPrincipal SecurityUserPrincipal principal,
            @PathVariable Long id
    ) {
        return postService.unpublish(workspaceId, principal.getId(), id);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@ActiveWorkspace Long workspaceId, @PathVariable Long id) {
        postService.delete(workspaceId, id);
    }
}
