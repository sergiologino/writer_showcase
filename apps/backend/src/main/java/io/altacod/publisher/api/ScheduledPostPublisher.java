package io.altacod.publisher.api;

import io.altacod.publisher.post.PostRepository;
import io.altacod.publisher.post.PostStatus;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;

@Component
class ScheduledPostPublisher {
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(ScheduledPostPublisher.class);
    private final PostRepository posts;
    private final PostService service;

    ScheduledPostPublisher(PostRepository posts, PostService service) {
        this.posts = posts;
        this.service = service;
    }

    @Scheduled(fixedDelay = 5000)
    void publishDuePosts() {
        var now = Instant.now();
        for (var post : posts.findTop50ByStatusAndScheduledPublishAtLessThanEqualOrderByScheduledPublishAtAsc(
                PostStatus.SCHEDULED, now)) {
            try {
                service.publishScheduled(post.getWorkspace().getId(), post.getId(), now);
            } catch (RuntimeException failure) {
                log.warn("Could not publish scheduled post {}", post.getId(), failure);
            }
        }
    }
}
