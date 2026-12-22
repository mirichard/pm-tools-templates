# Render repository-controlled data only in escaped text contexts.
def text:
  if type == "string" then @html else error("Expected text") end;
def count:
  if type == "number" and isfinite and . >= 0 and . <= 9007199254740991 and . == floor
  then tostring else error("Invalid issue count") end;
def issue_number:
  if type == "number" and . > 0 then count else error("Invalid issue number") end;
def percent:
  if type == "number" and isfinite and . >= 0 and . <= 100
  then tostring else error("Invalid milestone progress percentage") end;
def label_class:
  if . == "high-priority" or . == "priority-high" or . == "high" then "label label-high"
  elif . == "bug" then "label label-bug"
  elif . == "feature" or . == "enhancement" then "label label-feature"
  else "label" end;
def labels:
  if type != "array" then error("Invalid issue labels") else
    map(. as $label | "<span class=\"\($label | label_class)\">\($label | ascii_upcase | text)</span>") | join(" ")
  end;
def milestones:
  .data.repository.milestones.nodes as $nodes |
  if ($nodes | type) != "array" then error("Invalid milestone collection") else
    $nodes | map(select(.dueOn != null) |
      . as $m |
      ($m.closed.totalCount | count) as $closed |
      ($m.total.totalCount | count) as $total |
      ($m.progressPercentage | percent) as $percent |
      if $m.closed.totalCount > $m.total.totalCount then error("Inconsistent milestone counts") else
        "<div class=\"milestone-card\">
          <div class=\"milestone-title\">\($m.title | text)</div>
          <div class=\"milestone-date\">Due: \($m.dueOn | fromdateiso8601 | strftime("%B %d, %Y"))</div>
          <div class=\"progress-bar\">
            <div class=\"progress-fill\" style=\"width: \($percent)%\"></div>
          </div>
          <div>\($closed)/\($total) issues completed (\($m.progressPercentage | floor)%)</div>
        </div>"
      end) | join("\n")
  end;
def issues:
  if type != "array" then error("Invalid issue collection") else
    map(. as $issue |
      "<div class=\"issue-item\">
        <div><strong>#\($issue.number | issue_number)</strong>: \($issue.title | text)</div>
        <div class=\"issue-meta\">
          <span>Created: \($issue.created_at | fromdateiso8601 | strftime("%B %d"))</span>
          \($issue.labels | labels)
          \(if $issue.milestone != null then "| Milestone: \($issue.milestone | text)" else "" end)
          \(if $issue.due_date != null then "| Due: \($issue.due_date | fromdateiso8601 | strftime("%B %d"))" else "" end)
          | Assigned: \($issue.assignee | text)
        </div>
      </div>") | join("\n")
  end;
if $mode == "milestones" then milestones
elif $mode == "issues" then issues
else error("Invalid email fragment mode") end
