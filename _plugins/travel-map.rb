# Builds the dataset for the travel map page (`/map/`).
#
# Location resolution order for each post:
#   1. `lat` and `lng` front matter values (used as manual overrides)
#   2. the first Google Maps coordinate found in the post body
#
# Posts tagged/categorised as Iraq, marked with `map: false`, or resolved
# outside Iran's bounding box are left off the map.

module TravelMap
  COORD_3D = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/
  COORD_AT = /\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/

  IRAN_LAT_RANGE = (24.0..41.0)
  IRAN_LNG_RANGE = (43.0..64.0)
  EXCLUDED_LABELS = ['عراق'].freeze

  module_function

  def extract_coordinates(content)
    content.to_s.each_line do |line|
      next unless line.include?('google') && (line.include?('maps') || line.include?('search'))

      match = COORD_3D.match(line) || COORD_AT.match(line)
      return [match[1].to_f, match[2].to_f] if match
    end
    nil
  end

  def labels(value)
    Array(value).map(&:to_s)
  end

  def in_iran?(lat, lng)
    IRAN_LAT_RANGE.cover?(lat) && IRAN_LNG_RANGE.cover?(lng)
  end

  def build(site)
    points = []

    site.posts.docs.each do |post|
      next if post.data['map'] == false

      tags = labels(post.data['tags'])
      categories = labels(post.data['categories'])
      next if (tags + categories).any? { |label| EXCLUDED_LABELS.include?(label) }

      lat = post.data['lat']
      lng = post.data['lng']
      if lat.nil? || lng.nil?
        coords = extract_coordinates(post.content)
        next unless coords

        lat, lng = coords
      end

      lat = lat.to_f
      lng = lng.to_f
      next unless in_iran?(lat, lng)

      points << {
        'title' => post.data['title'].to_s,
        'url' => "#{site.baseurl.to_s.chomp('/')}#{post.url}",
        'description' => post.data['description'].to_s,
        'tags' => tags,
        'categories' => categories,
        'date' => post.date.strftime('%Y-%m-%d'),
        'lat' => lat,
        'lng' => lng
      }
    end

    points.sort_by! { |point| [point['date'], point['title']] }.reverse!
    site.data['travel_map_points'] = points
  end
end

Jekyll::Hooks.register :site, :post_read do |site|
  TravelMap.build(site)
end
