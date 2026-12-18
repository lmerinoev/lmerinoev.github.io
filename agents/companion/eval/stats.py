"""Pure statistics for small evals. No dependencies."""
import math


def wilson(passes, n, z=1.96):
    """Wilson score interval (lo, hi) for passes out of n trials."""
    if n == 0:
        return 0.0, 1.0
    p = passes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def binomial_se(p, n):
    """Standard error of a pass rate p measured on n trials."""
    return math.sqrt(p * (1 - p) / n)


def paired_diff(a_scores, b_scores):
    """Compare two agents on the same tasks.

    Returns (mean difference a - b, standard error of that mean, z).
    The standard error uses the sample standard deviation of the
    per-task differences (n - 1 in the denominator).
    """
    if len(a_scores) != len(b_scores) or len(a_scores) < 2:
        raise ValueError("need two equally long lists of 2+ scores")
    diffs = [a - b for a, b in zip(a_scores, b_scores)]
    n = len(diffs)
    mean = sum(diffs) / n
    variance = sum((d - mean) ** 2 for d in diffs) / (n - 1)
    se = math.sqrt(variance / n)
    if se == 0:
        return mean, 0.0, 0.0 if mean == 0 else math.copysign(
            math.inf, mean)
    return mean, se, mean / se


def pass_hat_k(trials_by_task, k):
    """pass^k: the probability that k independent trials of one task
    all pass, averaged over tasks.

    trials_by_task is a list with one list of booleans per task. For a
    task with c passes in n trials the unbiased estimate is
    C(c, k) / C(n, k). Every task needs at least k trials.
    """
    estimates = []
    for trials in trials_by_task:
        n, c = len(trials), sum(bool(t) for t in trials)
        if n < k:
            raise ValueError(f"a task has {n} trials, fewer than k={k}")
        estimates.append(math.comb(c, k) / math.comb(n, k))
    return sum(estimates) / len(estimates)
