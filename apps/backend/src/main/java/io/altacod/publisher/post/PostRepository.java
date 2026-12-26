package io.altacod.publisher.post;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.time.Instant;
import java.util.Optional;

public interface PostRepository extends JpaRepository<PostEntity, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from PostEntity p where p.id = :id")
    Optional<PostEntity> findForDelivery(@Param("id") Long id);

    List<PostEntity> findTop50ByStatusAndScheduledPublishAtLessThanEqualOrderByScheduledPublishAtAsc(
            PostStatus status, Instant now);

    @Query("""
            select p from PostEntity p where p.workspace.id = :workspace and p.author.id = :author
            and p.status = io.altacod.publisher.post.PostStatus.PUBLISHED
            and p.visibility = io.altacod.publisher.post.PostVisibility.PUBLIC
            and not exists (select l.id from io.altacod.publisher.channel.ChannelOutboundLogEntity l
                where l.post = p and l.channelType = :channel
                and (l.status = io.altacod.publisher.channel.ChannelDeliveryStatus.SENT
                     or (l.requestedDeliveryAt is not null and l.nextRetryAt is not null)))
            order by p.id desc
            """)
    Page<PostEntity> findChannelCandidates(@Param("workspace") Long workspace, @Param("author") Long author,
            @Param("channel") io.altacod.publisher.channel.ChannelType channel, Pageable pageable);

    Optional<PostEntity> findByIdAndWorkspaceId(Long id, Long workspaceId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from PostEntity p where p.id = :id and p.workspace.id = :workspaceId")
    Optional<PostEntity> findByIdAndWorkspaceIdForUpdate(@Param("id") Long id, @Param("workspaceId") Long workspaceId);

    Optional<PostEntity> findByWorkspaceIdAndLocalId(Long workspaceId, String localId);

    /** Lowercase LIKE pattern with {@code %} wildcards, or {@code null} to skip text filter (avoids PG {@code lower(bytea)} from Hibernate concat). */
    @Query("""
            select p from PostEntity p
            where p.workspace.id = :workspaceId
            and (:status is null or p.status = :status)
            and (:qPattern is null or lower(p.title) like :qPattern
                      or lower(coalesce(p.excerpt, '')) like :qPattern)
            """)
    Page<PostEntity> findWorkspaceFeed(
            @Param("workspaceId") Long workspaceId,
            @Param("status") PostStatus status,
            @Param("qPattern") String qPattern,
            Pageable pageable
    );

    boolean existsByWorkspaceIdAndSlug(Long workspaceId, String slug);

    Optional<PostEntity> findByWorkspaceIdAndSlug(Long workspaceId, String slug);

    @EntityGraph(attributePaths = {"workspace", "author", "author.avatarMedia"})
    @Query("""
            select p from PostEntity p
            join p.workspace w
            where w.slug = :workspaceSlug
            and p.visibility = io.altacod.publisher.post.PostVisibility.PUBLIC
            and p.status = io.altacod.publisher.post.PostStatus.PUBLISHED
            order by coalesce(p.publishedAt, p.createdAt) desc
            """)
    Page<PostEntity> findPublicByWorkspaceSlug(@Param("workspaceSlug") String workspaceSlug, Pageable pageable);

    @EntityGraph(attributePaths = {
            "workspace",
            "author",
            "author.avatarMedia",
            "category",
            "tags"
    })
    @Query("""
            select p from PostEntity p
            join p.workspace w
            where p.slug = :slug and w.slug = :workspaceSlug
            and p.visibility = io.altacod.publisher.post.PostVisibility.PUBLIC
            and p.status = io.altacod.publisher.post.PostStatus.PUBLISHED
            """)
    Optional<PostEntity> findPublishedPublic(
            @Param("slug") String slug,
            @Param("workspaceSlug") String workspaceSlug
    );

    @Query("""
            select distinct w.slug from PostEntity p
            join p.workspace w
            where p.visibility = io.altacod.publisher.post.PostVisibility.PUBLIC
            and p.status = io.altacod.publisher.post.PostStatus.PUBLISHED
            order by w.slug asc
            """)
    List<String> findPublicWorkspaceSlugs();

    @EntityGraph(attributePaths = {"workspace"})
    @Query("""
            select p from PostEntity p
            join p.workspace w
            where p.visibility = io.altacod.publisher.post.PostVisibility.PUBLIC
            and p.status = io.altacod.publisher.post.PostStatus.PUBLISHED
            order by coalesce(p.publishedAt, p.updatedAt, p.createdAt) desc
            """)
    List<PostEntity> findPublishedPublicForSitemap();
}
